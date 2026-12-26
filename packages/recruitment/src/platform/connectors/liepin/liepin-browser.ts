import { setTimeout as delay } from 'node:timers/promises';
import { PlatformError, platformHttpError } from '@jobhunter/recruitment/platform-contracts';
import { z } from 'zod';
import { associateBrowserFailure } from '../../application/response-diagnostics.js';
import { recordPlatformRequest } from '../../application/platform-requests.js';
import { recordPlatformTiming } from '../../application/platform-metrics.js';
import type { PlatformRequestPacer } from '../browser/request-pacing.js';
import { liepinTitleError, liepinVerificationError } from './liepin-verification.js';

const bodyLimit = 2 * 1024 * 1024;
// 官网中转页可能在文档载入后再跳转。只旁听这一小段时间，不刷新或主动访问跳转目标。
const redirectObservationMs = 3_000;
const frameTreeSchema = z.object({
  frameTree: z.object({ frame: z.object({ loaderId: z.string().min(1) }) }),
});
const paginationSchema = z.object({
  result: z.object({
    value: z.union([
      z.enum(['button', 'scroll', 'hidden-scroll', 'missing-sentinel']),
      z.object({ gate: z.string().max(512) }),
    ]),
  }),
});
const eventSchema = z.object({
  sessionId: z.string(),
  method: z.string(),
  params: z.object({
    requestId: z.string().optional(),
    frameId: z.string().optional(),
    url: z.string().optional(),
    loaderId: z.string().optional(),
    type: z.string().optional(),
    frame: z
      .object({ id: z.string().optional(), url: z.string(), parentId: z.string().optional() })
      .optional(),
    request: z
      .object({
        url: z.string(),
        method: z.string(),
        postData: z.string().max(20_000).optional(),
      })
      .optional(),
    response: z.object({ status: z.number().int(), mimeType: z.string() }).optional(),
    redirectResponse: z.object({ status: z.number().int() }).optional(),
  }),
});

/** 官网导航产生的正文及真实列表请求模板，仅供会话内部消费。 */
interface PageResponse {
  readonly response: Response;
  readonly template?: string | undefined;
}

/** 单次官网导航使用独立工作集，旧请求事件无法覆盖当前页。 */
interface Navigation {
  readonly url: string;
  readonly list?: { endpoint: string; keyword: string; page: number } | undefined;
  readonly signal: AbortSignal;
  readonly resolve: (result: PageResponse) => void;
  readonly reject: (error: PlatformError) => void;
  documentId?: string;
  frameId?: string;
  redirect?: { error: PlatformError; timer: ReturnType<typeof setTimeout> };
  loaderId?: string;
  readonly scrollLoaderId?: string | undefined;
  sawDifferentPage?: boolean;
  requestId?: string;
  template?: string;
  status?: number;
  mimeType?: string;
  documentMime?: string;
}

/** 通过现有 CDP 窗口导航，仅读取该页面真实产生的列表和文档响应。 */
export class LiepinBrowserNavigation {
  readonly #abort = new AbortController();
  #pending: Navigation | undefined;
  #mainFrameId: string | undefined;

  public constructor(
    private readonly input: {
      sessionId: string;
      call: (method: string, params: unknown, signal: AbortSignal) => Promise<unknown>;
      pacer: PlatformRequestPacer;
      gateSignal?: AbortSignal;
      onGate?: (error: PlatformError) => void;
    },
  ) {}

  /** 连接中断时立即结束页面等待，不再处理旧页面事件。 */
  public disconnect(): void {
    this.#abort.abort();
    this.#pending?.reject(new PlatformError('session_unavailable'));
    this.#clearPending();
  }

  /** 正常结束、取消及断线都要释放当前中转观察，不能影响下一次导航。 */
  #clearPending(): void {
    clearTimeout(this.#pending?.redirect?.timer);
    this.#pending = undefined;
  }

  /** 先订阅本次页面响应，再按配置发送一次导航；超时不重发。 */
  public async read(
    url: string,
    signal: AbortSignal,
    list?: Navigation['list'],
  ): Promise<PageResponse> {
    if (this.#pending) throw new PlatformError('session_unavailable');
    const { gateSignal } = this.input;
    gateSignal?.throwIfAborted();
    const navigationSignal = AbortSignal.any([
      signal,
      this.#abort.signal,
      ...(gateSignal ? [gateSignal] : []),
    ]);
    try {
      // 1、详情和续页在本次导航前等待，首屏查询直接使用固定间隔。
      if (!list || list.page > 0) {
        const [minimum, maximum] = list ? [20_000, 35_000] : [10_000, 18_000];
        const waitMs = minimum + Math.floor(Math.random() * (maximum - minimum + 1));
        const started = performance.now();
        try {
          await delay(waitMs, undefined, { signal: navigationSignal });
        } finally {
          recordPlatformTiming('pacingMs', performance.now() - started);
        }
      }
      // 2、随机等待及配置间隔均不占宿主网络许可，获准后才操作页面。
      const response = await this.input.pacer.run(navigationSignal, () =>
        this.#navigate(url, navigationSignal, list),
      );
      gateSignal?.throwIfAborted();
      return response;
    } catch (error) {
      // 3、计时器和 CDP 各自包装取消错误，优先保留触发中断的原始访问限制。
      gateSignal?.throwIfAborted();
      throw error;
    }
  }

  /** 同一份许可覆盖导航至正文读取，超时预算不计入节流或排队时间。 */
  async #navigate(
    url: string,
    navigationSignal: AbortSignal,
    list: Navigation['list'],
  ): Promise<PageResponse> {
    const operation = AbortSignal.any([navigationSignal, AbortSignal.timeout(18_000)]);
    let onAbort: () => void = () => undefined;
    try {
      operation.throwIfAborted();
      // 2.a、先识别原搜索页布局，再为即将发生的唯一翻页动作安装观察器。
      const control =
        list && list.page > 0
          ? await this.#paginationControl(list, 'detect', operation)
          : undefined;
      // 滚动在原文档内进行，先固定其加载标识，防止旧文档迟到的同词同页响应串入。
      const scrollLoaderId =
        control === 'scroll'
          ? frameTreeSchema.parse(await this.input.call('Page.getFrameTree', {}, operation))
              .frameTree.frame.loaderId
          : undefined;
      operation.throwIfAborted();
      const response = new Promise<PageResponse>((resolve, reject) => {
        const pending: Navigation = {
          url,
          list,
          scrollLoaderId,
          signal: operation,
          resolve,
          reject,
        };
        this.#pending = pending;
        onAbort = () => {
          // 2.b、观察不能延长本次导航预算；超时仍报告已收到的重定向，主动取消优先。
          if (pending.redirect && !navigationSignal.aborted) {
            reject(pending.redirect.error);
            return;
          }
          // 2.c、若官网仅发出错误页码，不允许把首页当作续批结果。
          let reason = 'browser_response_timeout';
          if (pending.scrollLoaderId && !pending.requestId) {
            if (pending.sawDifferentPage) {
              reject(new PlatformError('parse_changed', null, 'list_pagination'));
              return;
            }
            reason = 'liepin_page_request_timeout';
          }
          reject(new PlatformError('session_unavailable', null, reason));
        };
        operation.addEventListener('abort', onAbort, { once: true });
      });
      // 2.d、布局探测仅检查现有页面，只有这一次翻页或导航会请求新内容。
      if (!control) recordPlatformRequest(list ? 'list' : 'detail');
      const navigate =
        control && list
          ? this.#paginationControl(list, control, operation)
          : this.input.call('Page.navigate', { url }, operation).then((raw) => {
              const result = z.object({ errorText: z.string().optional() }).parse(raw);
              // 中转页主动替换文档时，旧导航的 ERR_ABORTED 不能覆盖后续验证信号。
              if (result.errorText && !this.#pending?.redirect)
                throw new PlatformError('network_error', null, 'browser_request_failed');
            });
      const [result] = await Promise.all([response, navigate]);
      return result;
    } finally {
      operation.removeEventListener('abort', onAbort);
      this.#clearPending();
    }
  }

  /** 先识别官网布局，观察器就绪后重新校验同一布局，点击按钮或滚动职位列表一次。 */
  async #paginationControl(
    list: NonNullable<Navigation['list']>,
    action: 'detect' | 'button' | 'scroll',
    signal: AbortSignal,
  ): Promise<'button' | 'scroll'> {
    const expression = `(() => {
      // 1、只操作当前关键词的官网搜索页，搜索页与详情页各自保留位置。
      const url = new URL(location.href);
      // 1.a、处理详情期间列表可能已被重定向。仅传递安全中心路径供统一判定。
      if (url.origin === 'https://safe.liepin.com') return { gate: url.origin + url.pathname };
      if (url.origin !== 'https://www.liepin.com' || url.pathname !== '/zhaopin/' ||
          url.searchParams.get('key') !== ${JSON.stringify(list.keyword)}) return false;
      const visible = (element) => element.getClientRects().length > 0;
      const pagers = [...document.querySelectorAll('.list-pagination-box .ant-pagination')].filter(visible);
      if (pagers.length) {
        // 2.a、按钮布局核对当前页；歧义、禁用或末页时终止本次动作。
        if (${JSON.stringify(action === 'scroll')} || pagers.length !== 1) return false;
        const current = pagers[0].querySelector('.ant-pagination-item-active');
        const next = pagers[0].querySelector('.ant-pagination-next:not([aria-disabled="true"]) button:not([disabled]):not([aria-disabled="true"])');
        if (current?.getAttribute('title') !== ${JSON.stringify(String(list.page))} || !next || !visible(next)) return false;
        if (${JSON.stringify(action === 'button')}) next.click();
        return 'button';
      }
      // 2.b、只滚动承载职位卡的容器，让官网自己的加载哨兵进入列表视口。
      const lists = [...document.querySelectorAll('.job-list-box')].filter(visible);
      if (${JSON.stringify(action === 'button')} || lists.length !== 1) return false;
      const box = lists[0];
      if (!box.querySelector(':scope > .job-list-item') ||
          box.clientHeight <= 0 || box.scrollHeight <= box.clientHeight ||
          !['auto', 'scroll', 'overlay'].includes(getComputedStyle(box).overflowY)) return false;
      // 2.c、分栏布局使用构建生成的样式名，仅按职位卡后唯一的空占位识别加载哨兵。
      const named = box.querySelectorAll(':scope > .job-list-sentinel');
      if (named.length === 0 && box.parentElement?.matches('.search-jobs-redesign-split')) {
        const markers = [...box.children].filter(node =>
          node.matches('div:not(.job-list-item):not([role]):not([tabindex])') &&
          !node.childElementCount && !node.textContent.trim() && node.clientHeight === 1 &&
          getComputedStyle(node).visibility === 'visible');
        if (markers.length !== 1 || markers[0] !== box.lastElementChild ||
            !markers[0].previousElementSibling?.matches('.job-list-item')) return 'missing-sentinel';
      } else if (named.length !== 1) return 'missing-sentinel';
      if (${JSON.stringify(action === 'scroll')}) box.scrollTo({top: box.scrollHeight, behavior: 'instant'});
      return document.hidden ? 'hidden-scroll' : 'scroll';
    })()`;
    const result = paginationSchema.safeParse(
      await this.input.call('Runtime.evaluate', { expression, returnByValue: true }, signal),
    );
    const value = result.success ? result.data.result.value : undefined;
    if (typeof value === 'object') {
      const destination = URL.parse(value.gate);
      const gate = destination && liepinVerificationError(destination, null);
      if (gate) throw gate;
    }
    if (value === 'missing-sentinel')
      throw new PlatformError('session_unavailable', null, 'liepin_pagination_sentinel');
    const control = value === 'hidden-scroll' ? 'scroll' : value;
    if (
      (control !== 'button' && control !== 'scroll') ||
      (action !== 'detect' && control !== action)
    )
      throw new PlatformError('session_unavailable', null, 'liepin_pagination_control');
    // 探测和操作之间页面可能变化。仅在官网确认已点击或滚动后计数，后续失败仍算本次请求。
    if (action !== 'detect') recordPlatformRequest('list');
    // 3、隐藏窗口可能只更新 scrollTop 而不派发滚动和相交事件。滚动后推进一帧，
    // 连续翻页时还要先让官网观察到上次追加后哨兵已离开视口。无需激活窗口或保留图像。
    if (value === 'hidden-scroll' && (action === 'scroll' || list.page > 1)) {
      await this.input.call(
        'Page.captureScreenshot',
        { clip: { x: 0, y: 0, width: 1, height: 1, scale: 1 }, captureBeyondViewport: false },
        signal,
      );
    }
    return control;
  }

  /** 区分主文档、目标列表和无关资源，遇到官网验证及登录立即停止。 */
  public accept(raw: unknown): void {
    const pending = this.#pending;
    if (this.#abort.signal.aborted || this.input.gateSignal?.aborted) return;
    const parsed = eventSchema.safeParse(raw);
    if (!parsed.success || parsed.data.sessionId !== this.input.sessionId) return;
    const { method, params } = parsed.data;
    const { frame, request, requestId, type, response, redirectResponse } = params;
    // 1、列表或上一条详情返回后仍可能跳转。只接受本页的主框架，不跟踪子框架或资源。
    let destination: string | undefined;
    if (method === 'Page.frameNavigated' && frame && !frame.parentId) {
      if (frame.id) this.#mainFrameId = frame.id;
      destination = frame.url;
    } else if (this.#mainFrameId && params.frameId === this.#mainFrameId) {
      if (method === 'Page.navigatedWithinDocument') destination = params.url;
      if (method === 'Network.requestWillBeSent' && type === 'Document') destination = request?.url;
    }
    if (destination) {
      const url = URL.parse(destination);
      const status = pending?.redirect?.error.evidence?.httpStatus ?? redirectResponse?.status;
      const gate = url && pageGate(url, status ?? null);
      if (gate) {
        pending?.reject(gate);
        this.input.onGate?.(gate);
        return;
      }
    }
    if (!pending) return;
    // 1、主文档以本次明确导航的初始 URL 关联，后续重定向沿用请求 ID。
    if (
      method === 'Network.requestWillBeSent' &&
      type === 'Document' &&
      request?.url === pending.url &&
      requestId &&
      !pending.documentId
    ) {
      pending.documentId = requestId;
      if (params.frameId) {
        pending.frameId = params.frameId;
        this.#mainFrameId = params.frameId;
      }
      if (params.loaderId) pending.loaderId = params.loaderId;
    }
    if (method === 'Page.frameNavigated' && frame && !frame.parentId) {
      if (pending.frameId && frame.id && pending.frameId !== frame.id) return;
      observeDestination(pending, frame.url);
    }
    // 1.a、站内中转可由原请求继续 30x，也可由同一主框架发起新导航或更新页面地址。
    if (method === 'Network.requestWillBeSent' && request && requestId) {
      const sameDocument = requestId === pending.documentId;
      const sameFrame =
        pending.redirect &&
        type === 'Document' &&
        pending.frameId &&
        pending.frameId === params.frameId;
      if ((sameDocument && redirectResponse) || sameFrame)
        observeDestination(pending, request.url, redirectResponse?.status);
    }
    if (
      method === 'Page.navigatedWithinDocument' &&
      pending.frameId &&
      params.frameId === pending.frameId &&
      params.url
    )
      observeDestination(pending, params.url);
    // 1.b、开始中转后只接收导航信号。中转页的正文、旧请求失败或列表均不能作为当前结果。
    if (pending.redirect) return;
    if (!requestId) return;
    if (method === 'Network.requestWillBeSent' && request) {
      // 2、列表必须由网页发出且关键词和零基页码均匹配本次导航。
      if (pending.list) {
        if (
          pending.requestId ||
          (pending.scrollLoaderId && params.loaderId !== pending.scrollLoaderId) ||
          (pending.loaderId && params.loaderId !== pending.loaderId) ||
          request.method !== 'POST' ||
          request.url !== pending.list.endpoint ||
          !request.postData
        )
          return;
        const conditions = searchConditions(request.postData);
        if (conditions?.key !== pending.list.keyword) return;
        if (conditions.currentPage !== pending.list.page) {
          pending.sawDifferentPage = true;
          return;
        }
        pending.template = request.postData;
        pending.requestId = requestId;
      } else if (requestId === pending.documentId) pending.requestId = requestId;
    }
    if (requestId !== pending.requestId && requestId !== pending.documentId) return;
    if (method === 'Network.responseReceived' && response) {
      if (requestId === pending.documentId && pending.list && response.status === 200) {
        pending.documentMime = response.mimeType;
        return;
      }
      pending.requestId = requestId;
      pending.status = response.status;
      pending.mimeType = response.mimeType;
    }
    if (method === 'Network.loadingFinished' && requestId === pending.requestId)
      void this.#finish(pending, requestId);
    else if (method === 'Network.loadingFinished' && pending.documentMime && !pending.requestId)
      void this.#finish(pending, requestId, pending.documentMime);
    if (method === 'Network.loadingFailed') {
      const failure =
        requestId === pending.requestId && pending.status !== undefined
          ? classifyLiepinBrowserResponse(
              pending.status,
              pending.mimeType ?? '',
              '',
              !!pending.list,
            )
          : undefined;
      pending.reject(failure ?? new PlatformError('network_error', null, 'browser_request_failed'));
    }
  }

  /** 读取完整有界正文，将协议失败与浏览器正文读取失败区分。 */
  async #finish(pending: Navigation, requestId: string, documentMime?: string): Promise<void> {
    const status = documentMime ? 200 : pending.status;
    const mime = documentMime ?? pending.mimeType ?? '';
    const list = !documentMime && !!pending.list;
    if (status === undefined || status < 200 || status > 599) {
      pending.reject(new PlatformError('parse_changed', null, 'browser_response_unavailable'));
      return;
    }
    try {
      const result = z
        .object({
          body: z.string().max(bodyLimit * 2),
          base64Encoded: z.boolean(),
        })
        .parse(await this.input.call('Network.getResponseBody', { requestId }, pending.signal));
      if (pending.redirect) return;
      const bytes = Buffer.from(result.body, result.base64Encoded ? 'base64' : 'utf8');
      if (bytes.length > bodyLimit) throw new Error('body limit');
      const body = bytes.toString('utf8');
      const error = classifyLiepinBrowserResponse(status, mime, body, list);
      if (error) {
        associateBrowserFailure(error, status, body);
        pending.reject(error);
      } else if (!documentMime) {
        pending.resolve({
          response: new Response(new Uint8Array(bytes), {
            status,
            headers: { 'content-type': mime },
          }),
          template: pending.template,
        });
      }
    } catch {
      // 搜索页外壳不可读时仍等待实际列表；不能用该外壳替代列表。
      if (!documentMime && !pending.redirect)
        pending.reject(
          classifyLiepinBrowserResponse(status, mime, '', list) ??
            new PlatformError('parse_changed', null, 'browser_response_unavailable'),
        );
    }
  }
}

/** 未知站内跳转只保留第一次状态码，等待官网自然给出更具体的验证或登录信号。 */
function observeDestination(pending: Navigation, destination: string, status?: number): void {
  const url = URL.parse(destination);
  const code = pending.redirect?.error.evidence?.httpStatus ?? status;
  const failure = url ? pageGate(url, code ?? null) : undefined;
  if (failure) {
    pending.reject(failure);
    return;
  }
  if (code === undefined || url?.href === pending.url) return;
  // 浏览器本地错误页不代表猎聘下发了站外跳转。
  if (url?.protocol === 'chrome-error:' && status === undefined) return;
  if (url?.protocol !== 'https:' || !url.hostname.endsWith('.liepin.com')) {
    pending.reject(platformHttpError('access_blocked', code, 'redirect_external'));
    return;
  }
  // 站内多次跳转不续期。拒绝保存地址和查询参数，也不读取中转页正文。
  if (!pending.redirect) {
    const error = platformHttpError('access_blocked', code, 'redirect_internal_other');
    const timer = setTimeout(() => {
      pending.reject(error);
    }, redirectObservationMs);
    pending.redirect = { error, timer };
  }
}

/** 只在官方猎聘域识别登录和验证路径，不将原始地址写入错误。 */
function pageGate(url: URL, status: number | null): PlatformError | undefined {
  const verification = liepinVerificationError(url, status);
  if (verification) return verification;
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.liepin.com')) return undefined;
  if (
    url.hostname === 'passport.liepin.com' ||
    /(?:^|\/)(?:login|signin)(?:\/|$)/i.test(url.pathname)
  )
    return platformHttpError('access_blocked', status, 'redirect_login');
  return undefined;
}

/** 借鉴前程无忧的分层诊断，只有明确验证或登录标记才归为访问限制。 */
export function classifyLiepinBrowserResponse(
  status: number,
  mime: string,
  body: string,
  list: boolean,
): PlatformError | undefined {
  if (status !== 200) {
    return platformHttpError(
      status === 429
        ? 'rate_limited'
        : status === 401 || status === 403
          ? 'access_blocked'
          : 'upstream_error',
      status,
    );
  }
  if (/^(?:text\/html|application\/xhtml\+xml)\b/i.test(mime)) {
    const gate = liepinTitleError(body);
    if (gate) return gate;
  }
  if (list ? !/^application\/json\b/i.test(mime) : !/^text\/html\b/i.test(mime))
    return platformHttpError('parse_changed', status, 'content_type');
  return undefined;
}

/** 从自然发出的请求中只提取匹配本页所需的非敏感字段。 */
function searchConditions(body: string): { key: string; currentPage: number } | undefined {
  try {
    const parsed = z
      .object({
        data: z.object({
          mainSearchPcConditionForm: z.object({ key: z.string(), currentPage: z.number().int() }),
        }),
      })
      .safeParse(JSON.parse(body));
    return parsed.success ? parsed.data.data.mainSearchPcConditionForm : undefined;
  } catch {
    return undefined;
  }
}
