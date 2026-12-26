import { associateBrowserFailure } from '../../application/response-diagnostics.js';
import { recordPlatformRequest } from '../../application/platform-requests.js';
import {
  PlatformError,
  platformHttpError,
  type PlatformBatch,
  type PlatformJobDetail,
  type PlatformRowObserver,
  type PlatformSession,
} from '@jobhunter/recruitment/platform-contracts';
import { z } from 'zod';
import { BossHttpSession } from './boss.js';
import type { BossPageState } from './boss-page-state.js';
import { BossPageLifecycle } from './boss-page-lifecycle.js';
import type { PlatformRequestPacer } from '../browser/request-pacing.js';

const origin = 'https://www.zhipin.com';
const recommendationPath = '/wapi/zpgeek/pc/recommend/job/list.json';
const searchPath = '/wapi/zpgeek/search/joblist.json';
const detailPath = '/wapi/zpgeek/job/detail.json';
const maxBytes = 2 * 1024 * 1024;
const eventSchema = z.object({
  sessionId: z.string().optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()),
});

/** 仅保留所选页已发出请求的关联信息；原始正文不进入持久层。 */
interface ObservedRequest {
  readonly url: URL;
  readonly actualUrl: string;
  readonly epoch: number;
  status?: number;
}

/** 一页尚未消费的真实响应；不通过刷新补齐历史记录。 */
interface ObservedPage {
  readonly url: URL;
  readonly response: Response;
  readonly observedAt: number;
}

/** BOSS 默认浏览器传输：正常页面动作产生 JSON，复用原协议和入库门槛。 */
export class BossBrowserSession implements PlatformSession {
  readonly #abort = new AbortController();
  readonly #requests = new Map<string, ObservedRequest>();
  readonly #remaining = new Set<string>();
  readonly #observedDetails = new Map<string, { response: Response; observedAt: number }>();
  #page: ObservedPage | undefined;
  #client: BossHttpSession | undefined;
  #query: string | undefined;
  #failure: PlatformError | undefined;
  #busy = false;
  #hasMore = true;
  readonly #lifecycle: BossPageLifecycle;
  readonly #listPath: string;
  #detail:
    | { securityId: string; resolve(response: Response): void; reject(error: unknown): void }
    | undefined;

  public constructor(
    private readonly input: {
      readonly sessionId: string;
      readonly searchKeyword?: string;
      /** 仅 Worker 自建页允许首批消费前的同源初始化导航。 */
      readonly initialNavigationUrl?: string;
      readonly inspectPage?: (signal: AbortSignal) => Promise<BossPageState>;
      readonly lifecycle?: BossPageLifecycle;
      readonly pacer?: PlatformRequestPacer;
      readonly call: (
        method: string,
        params: Record<string, unknown>,
        signal: AbortSignal,
      ) => Promise<unknown>;
      /** 只能点击通过本批校验的稳定职位链接，不能调用私有页面方法。 */
      readonly clickJob: (jobId: string, signal: AbortSignal) => Promise<void>;
      readonly loadNext?: (lastJobId: string, signal: AbortSignal) => Promise<void>;
      /** 独立后台窗口不抢占前台；显式借用调试页可沿用激活策略。 */
      readonly activateForNext?: boolean;
    },
  ) {
    this.#listPath = input.searchKeyword ? searchPath : recommendationPath;
    this.#lifecycle =
      input.lifecycle ??
      new BossPageLifecycle({
        allowInitialNavigation: !!input.initialNavigationUrl,
        inspectPage: input.inspectPage,
      });
  }

  /** 释放观察正文及在途等待，但不拥有或关闭用户授权的 Socket。 */
  public disconnect(): void {
    this.#lifecycle.disconnect();
    this.#fail(new PlatformError('session_unavailable', null, 'browser_disconnected'));
  }

  /** 所有异常采用固定脱敏错误，并冻结当前代次；不得自动刷新恢复。 */
  #fail(error: PlatformError): void {
    if (this.#abort.signal.aborted) return;
    this.#failure = error;
    this.#abort.abort();
    this.#client?.disconnect();
    this.#requests.clear();
    this.#remaining.clear();
    this.#observedDetails.clear();
    this.#page = undefined;
    this.#detail?.reject(error);
    this.#detail = undefined;
  }

  /** 只接收选定页面的两类 GET 请求；异步正文失败在本会话内处理。 */
  public accept(raw: unknown): void {
    if (this.#abort.signal.aborted) return;
    const parsed = eventSchema.safeParse(raw);
    if (!parsed.success || parsed.data.sessionId !== this.input.sessionId) return;
    const { method, params } = parsed.data;
    try {
      // 1、主页面导航会使原批次失效，不能重新加载后继续使用旧候选。
      if (method === 'Page.frameNavigated') {
        const frame = z
          .object({ parentId: z.string().optional(), url: z.string().optional() })
          .parse(params.frame);
        if (!frame.parentId) {
          // 1.a、首批之前只清空旧文档观察；首批开始后导航必须使候选失效。
          const epoch = this.#lifecycle.epoch;
          this.#lifecycle.navigate(frame.url);
          this.#lifecycle.assertCurrent();
          if (epoch !== this.#lifecycle.epoch) {
            this.#requests.clear();
            this.#observedDetails.clear();
            this.#page = undefined;
            this.#query = undefined;
          }
        }
        return;
      }
      // 2、只保留列表及当前详情的请求 ID；限制并发工作集。
      if (method === 'Network.requestWillBeSent') {
        const request = z
          .object({
            requestId: z.string(),
            redirectResponse: z.unknown().optional(),
            request: z.object({
              url: z.string().max(32_768),
              method: z.string(),
              postData: z.string().max(32_768).optional(),
            }),
          })
          .parse(params);
        const url = new URL(request.request.url);
        if (url.origin !== origin || ![this.#listPath, detailPath].includes(url.pathname)) return;
        const searchList = !!this.input.searchKeyword && url.pathname === this.#listPath;
        if (request.request.method !== (searchList ? 'POST' : 'GET') || request.redirectResponse)
          throw new PlatformError('parse_changed');
        // 2.a、搜索 POST 表单仅转换为内存解析上下文，绝不改写或重放官网请求。
        if (searchList) {
          if (!request.request.postData) throw new PlatformError('parse_changed');
          const form = new URLSearchParams(request.request.postData);
          if (form.get('query') !== this.input.searchKeyword)
            throw new PlatformError('session_unavailable', null, 'query_changed');
          for (const [key, value] of form) {
            if (url.searchParams.has(key)) throw new PlatformError('parse_changed');
            url.searchParams.append(key, value);
          }
        }
        if (url.pathname === this.#listPath) {
          if (
            this.#remaining.size > 0 ||
            this.#page ||
            [...this.#requests.values()].some((value) => value.url.pathname === this.#listPath)
          )
            throw new PlatformError('session_unavailable', null, 'duplicate_list');
          const query = new URLSearchParams(url.searchParams);
          query.delete('page');
          query.delete('_');
          query.sort();
          if (this.#query !== undefined && this.#query !== query.toString())
            throw new PlatformError('session_unavailable', null, 'query_changed');
          this.#query = query.toString();
          this.#observedDetails.clear();
        } else if (
          this.#query === undefined ||
          (!this.#detail &&
            !this.#page &&
            this.#remaining.size === 0 &&
            ![...this.#requests.values()].some((value) => value.url.pathname === this.#listPath))
        )
          return;
        if (this.#requests.size >= 8) throw new PlatformError('session_unavailable');
        this.#requests.set(request.requestId, {
          url,
          actualUrl: request.request.url,
          epoch: this.#lifecycle.epoch,
        });
      } else if (method === 'Network.responseReceived') {
        const response = z
          .object({
            requestId: z.string(),
            response: z.object({ status: z.number().int(), url: z.string() }),
          })
          .parse(params);
        const pending = this.#requests.get(response.requestId);
        if (pending) {
          if (response.response.url !== pending.actualUrl) throw new PlatformError('parse_changed');
          pending.status = response.response.status;
        }
      } else if (method === 'Network.loadingFinished') {
        const finished = z
          .object({ requestId: z.string(), encodedDataLength: z.number().optional() })
          .parse(params);
        const pending = this.#requests.get(finished.requestId);
        if (pending) {
          if ((finished.encodedDataLength ?? 0) > maxBytes)
            throw new PlatformError('parse_changed');
          void this.#finish(finished.requestId, pending);
        }
      } else if (
        method === 'Network.loadingFailed' &&
        typeof params.requestId === 'string' &&
        this.#requests.has(params.requestId)
      ) {
        throw new PlatformError('network_error', null, 'browser_request_failed');
      }
    } catch (error) {
      this.#fail(error instanceof PlatformError ? error : new PlatformError('parse_changed'));
    }
  }

  /** loadingFinished 后读取有界正文；不监听响应头或 Cookie。 */
  async #finish(requestId: string, request: ObservedRequest): Promise<void> {
    const status = request.status;
    const statusError =
      status === 200
        ? undefined
        : status === undefined
          ? new PlatformError('parse_changed')
          : platformHttpError(
              status === 429
                ? 'rate_limited'
                : status === 403
                  ? 'access_blocked'
                  : 'upstream_error',
              status,
            );
    let responseText: string | undefined;
    try {
      let rawResult: unknown;
      try {
        rawResult = await this.input.call(
          'Network.getResponseBody',
          { requestId },
          AbortSignal.any([this.#abort.signal, AbortSignal.timeout(10_000)]),
        );
      } catch {
        throw (
          statusError ?? new PlatformError('session_unavailable', null, 'response_body_unavailable')
        );
      }
      // 1.a、旧文档的异步正文不可回写，也不可用其错误冻结新文档。
      if (request.epoch !== this.#lifecycle.epoch) return;
      const result = z
        .object({ body: z.string().max(maxBytes * 2), base64Encoded: z.boolean() })
        .parse(rawResult);
      const bytes = Buffer.from(result.body, result.base64Encoded ? 'base64' : 'utf8');
      if (bytes.length > maxBytes) throw new PlatformError('parse_changed');
      responseText = bytes.toString('utf8');
      if (statusError) throw statusError;
      this.#abort.signal.throwIfAborted();
      // 2、风险响应立即冻结；业务内容仍由统一协议校验，不能用 DOM 摘要替代。
      const envelope = z
        .object({ code: z.number().int() })
        .parse(JSON.parse(responseText) as unknown);
      if (envelope.code !== 0)
        throw new PlatformError(
          envelope.code === 37 ? 'access_blocked' : 'upstream_error',
          envelope.code,
          envelope.code === 37 ? 'security_check' : 'envelope',
        );
      const response = new Response(bytes, { status: 200 });
      if (request.url.pathname === this.#listPath)
        this.#page = { url: request.url, response, observedAt: Date.now() };
      else {
        const securityId = request.url.searchParams.get('securityId');
        if (!securityId) throw new PlatformError('parse_changed');
        if (this.#detail?.securityId === securityId) this.#detail.resolve(response);
        else {
          // 2.a、官网可能自动打开首条；仅复用同轮实际响应，避免重复点击已选职位。
          if (this.#observedDetails.size >= 3) {
            const oldest = this.#observedDetails.keys().next().value;
            if (oldest) this.#observedDetails.delete(oldest);
          }
          this.#observedDetails.set(securityId, { response, observedAt: Date.now() });
        }
      }
    } catch (error) {
      if (request.epoch === this.#lifecycle.epoch) {
        const failure =
          statusError ??
          (error instanceof PlatformError ? error : new PlatformError('parse_changed'));
        if (status !== undefined && responseText !== undefined)
          associateBrowserFailure(failure, status, responseText);
        this.#fail(failure);
      }
    } finally {
      if (this.#requests.get(requestId) === request) this.#requests.delete(requestId);
    }
  }

  /** 首次必须消费连接后观察到的第一页；后续页不得跳页或更换查询。 */
  public async readNext(
    signal: AbortSignal,
    observe?: PlatformRowObserver,
  ): Promise<PlatformBatch> {
    return this.#exclusive(signal, async (operationSignal) => {
      operationSignal.throwIfAborted();
      if (this.#remaining.size > 0 || this.#client?.atCapacity())
        throw new PlatformError('session_unavailable');
      if (!this.#hasMore) return { candidates: [], hasMore: false };
      // 1、正常页面与真实列表共同就绪才消费，不刷新或构造接口请求。
      const epoch = await this.#waitForList(operationSignal);
      this.#lifecycle.assertCurrent(epoch);
      this.#lifecycle.lock();
      if (!this.#page)
        throw new PlatformError('session_unavailable', null, 'list_response_timeout');
      if (!this.#client) {
        this.#client = new BossHttpSession({
          cookies: [],
          observedListUrl: this.#page.url.href,
          ...(this.input.searchKeyword ? { searchKeyword: this.input.searchKeyword } : {}),
          browserResponse: (url, requestSignal, jobId) => this.#response(url, requestSignal, jobId),
        });
      }
      // 2、原解析器检查重复、公司身份及分页矛盾；记录可点击的当前批次。
      const batch = await this.#client.readNext(operationSignal, observe);
      this.#hasMore = batch.hasMore;
      this.#remaining.clear();
      for (const row of batch.candidates) this.#remaining.add(row.externalJobId);
      return batch;
    });
  }

  /** 首屏与预取只消费已有响应。主动滚动在取得名额后计时，直到列表就绪才归还。 */
  async #waitForList(signal: AbortSignal): Promise<number> {
    const ready = (active: AbortSignal): Promise<number> =>
      this.#lifecycle.waitReady(active, {
        timeoutMs: this.#client ? 20_000 : 60_000,
        available: () => this.#page !== undefined,
      });
    const load = this.input.loadNext;
    if (!this.#client || this.#page || !load) return ready(signal);
    // 1、激活期间可能已产生响应或在途请求，不能重复翻页。
    if (this.input.activateForNext !== false)
      await this.input.call(
        'Page.bringToFront',
        {},
        AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
      );
    const epoch = await this.#lifecycle.waitReady(signal, { timeoutMs: 20_000 });
    if (this.#hasObservedList()) return ready(signal);
    const lastJobId = this.#client.lastJobId;
    if (!lastJobId)
      throw new PlatformError('session_unavailable', null, 'next_page_control_unavailable');
    // 2、排队期间复核页面代次与预取，避免滚动已经变化的页面。
    const fetchNext = async (): Promise<number> => {
      this.#lifecycle.assertCurrent(epoch);
      const active = AbortSignal.any([signal, AbortSignal.timeout(25_000)]);
      if (!this.#hasObservedList()) {
        // 滚动控件不存在不算请求；动作完成后即计数，响应超时或校验失败也保留。
        await load(lastJobId, active);
        recordPlatformRequest('list');
      }
      return ready(active);
    };
    return this.input.pacer ? this.input.pacer.run(signal, fetchNext) : fetchNext();
  }

  /** 复核已到达或正在接收的列表，避免激活后重复滚动。 */
  #hasObservedList(): boolean {
    // 1、异步 CDP 回调会在 await 期间更新状态，须重新读取而非沿用先前判断。
    return (
      this.#page !== undefined ||
      [...this.#requests.values()].some((request) => request.url.pathname === this.#listPath)
    );
  }

  /** 去重候选只释放本地待处理状态，不点击页面或请求详情。 */
  public discardDetail(id: string): void {
    // 1、仅释放本批真实候选，不能用任意 ID 跳过尚未取得的列表。
    this.#lifecycle.assertCurrent();
    if (this.#busy || !this.#remaining.delete(id)) throw new PlatformError('session_unavailable');
  }

  /** 只允许当前批次详情，正常点击后等待同请求的真实 JSON。 */
  public async readDetail(id: string, signal: AbortSignal): Promise<PlatformJobDetail> {
    return this.#exclusive(signal, async (operationSignal) => {
      if (!this.#client || !this.#remaining.has(id)) throw new PlatformError('session_unavailable');
      const detail = await this.#client.readDetail(id, operationSignal);
      this.#remaining.delete(id);
      return detail;
    });
  }

  /** 将观察响应交给协议层；详情观察器须先于点击建立，防止漏掉快速响应。 */
  async #response(url: URL, signal: AbortSignal, jobId?: string): Promise<Response> {
    if (!jobId) {
      const page = this.#page;
      if (
        !page ||
        Date.now() - page.observedAt > 120_000 ||
        page.url.searchParams.get('page') !== url.searchParams.get('page')
      )
        throw new PlatformError('parse_changed');
      this.#page = undefined;
      return page.response;
    }
    const securityId = url.searchParams.get('securityId') ?? '';
    const observed = this.#takeObserved(securityId);
    if (observed) return observed;
    // 1、已有响应直接消费；新请求只在实际点击与读取期间占用网络名额。
    const read = (): Promise<Response> => this.#clickAndRead(jobId, securityId, signal);
    return this.input.pacer ? this.input.pacer.run(signal, read) : read();
  }

  /** 同一职位的自然响应只能取用一次，过期后只允许正常点击。 */
  #takeObserved(securityId: string): Response | undefined {
    const observed = this.#observedDetails.get(securityId);
    this.#observedDetails.delete(securityId);
    if (observed && Date.now() - observed.observedAt <= 120_000) return observed.response;
    return undefined;
  }

  /** 取得网络名额后才登记观察器，避免排队期间将无关页面请求作为本次响应。 */
  async #clickAndRead(jobId: string, securityId: string, caller: AbortSignal): Promise<Response> {
    this.#lifecycle.assertCurrent();
    // 排队期间可能刚好观察到当前职位的自然响应，避免再点击一次。
    const observed = this.#takeObserved(securityId);
    if (observed) return observed;
    const signal = AbortSignal.any([caller, AbortSignal.timeout(20_000)]);
    signal.throwIfAborted();
    // 1、先登记再触发点击，防止错过快速响应。
    const response = new Promise<Response>((resolve, reject) => {
      this.#detail = { securityId, resolve, reject };
    });
    // 2、立即登记拒绝处理，防止点击期间的取消产生未处理拒绝。
    void response.catch(() => undefined);
    const cancel = (): void => {
      this.#detail?.reject(
        new PlatformError(
          'session_unavailable',
          null,
          caller.aborted ? null : 'browser_operation_timeout',
        ),
      );
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      await this.input.clickJob(jobId, signal);
      // 只有页面确认触发了点击才计入请求，不依赖后续详情是否成功。
      recordPlatformRequest('detail');
      signal.throwIfAborted();
      return await response;
    } finally {
      signal.removeEventListener('abort', cancel);
      this.#detail = undefined;
    }
  }

  /** 取消或任何失败即冻结；不关闭底层授权连接，不重试上游请求。 */
  async #exclusive<T>(signal: AbortSignal, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const initialFailure = this.#currentFailure();
    if (initialFailure) throw initialFailure;
    if (this.#busy) throw new PlatformError('session_unavailable');
    this.#busy = true;
    // 节流和排队仅响应取消与断线，页面操作各自在取得许可后开始计时。
    const operationSignal = AbortSignal.any([signal, this.#abort.signal]);
    try {
      return await work(operationSignal);
    } catch (error) {
      const failure =
        this.#currentFailure() ??
        (signal.aborted
          ? new PlatformError('session_unavailable')
          : error instanceof PlatformError
            ? error
            : error instanceof Error && error.name === 'TimeoutError'
              ? new PlatformError('session_unavailable', null, 'browser_operation_timeout')
              : new PlatformError('session_unavailable'));
      this.#fail(failure);
      throw failure;
    } finally {
      this.#busy = false;
    }
  }

  /** 异步观察可在 await 期间改变错误；每次读取实时状态，避免静态窄化。 */
  #currentFailure(): PlatformError | undefined {
    return this.#failure;
  }
}
