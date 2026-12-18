import { logDiagnostic } from '@jobhunter/common/logging';
import { resolveBrowserExecutablePath } from '@jobhunter/common/browser/executable';
import type { Browser, BrowserContext, Page } from 'playwright';
import {
  BrowserPool,
  type BrowserSession,
  type BrowserSessionFactory,
  createPooledSourcePageClient,
  buildBrowserPageRequest,
  browserListMethod,
  collectBrowserList,
  readListResponse,
  type BrowserListPage,
  type BrowserListResponse,
  type BrowserRequestTemplate,
} from '@jobhunter/recruitment';
import {
  SourceError,
  classifyStatus,
  validateOfficialUrl,
  withAbort,
  type SourcePageClient,
  type SourcePageCollectionRequest,
  type SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';
import { setTimeout as delay } from 'node:timers/promises';
import { collectKuaishouPages } from './kuaishou-browser.js';
import { collectDidiMoka } from './didi-browser.js';
import { collectDjiPages } from './dji-browser.js';
import { collectMokaJobs } from './moka-browser.js';
import { collectJcetSap } from './jcet-browser.js';
import { readMokaPublicPage } from './moka-public-page.js';
import { collectCxtcCampus } from './cxtc-browser.js';
import { collectXymCampus } from './xym-campus-page.js';
import { collectWanxiangJobs } from './wanxiang-browser.js';

/** Worker 运行时数据结构或执行契约。 */
export interface BrowserSourceOptions {
  readonly headless?: boolean;
  readonly executablePath?: string;
  readonly navigationTimeoutMs?: number;
  readonly maximumPages?: number;
  readonly pageSampling?: 'sequential' | 'first-last';
}

/** Worker 运行时数据结构或执行契约。 */
const browserDebugEnabled = process.env.JOBHUNTER_BROWSER_DEBUG === '1';

/** Worker 运行时数据结构或执行契约。 */
function browserDebug(...values: unknown[]): void {
  if (browserDebugEnabled) logDiagnostic('debug', 'browser.source', { details: values });
}

const transientListRetryTimeoutMs = 15_000;
const transientListRetryAttempts = 3;

/** 浏览器池首次请求会话时才加载 Playwright，宿主注册来源时无需初始化浏览器依赖。 */
async function launchBrowser(options: BrowserSourceOptions): Promise<Browser> {
  const { chromium } = await import('playwright');
  const executablePath = resolveBrowserExecutablePath(options);
  return chromium.launch({
    headless: options.headless ?? true,
    ...(executablePath ? { executablePath } : {}),
  });
}

export {
  buildBrowserPageRequest,
  shouldReplayFirstPage,
  type BrowserRequestTemplate,
  type BrowserPageRequest,
} from '@jobhunter/recruitment';
/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function postData(response: Awaited<ReturnType<Page['waitForResponse']>>): Record<string, unknown> {
  try {
    const value: unknown = response.request().postDataJSON();
    if (typeof value === 'object' && value !== null && !Array.isArray(value))
      return value as Record<string, unknown>;
  } catch {
    // Normalize all provider-specific request parsing failures below.
  }
  throw new SourceError('parse_changed', 'Browser list request body was not valid JSON.');
}

/** Worker 运行时数据结构或执行契约。 */
interface BrowserCapturedPage {
  readonly page: BrowserListPage;
  readonly template: BrowserRequestTemplate;
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function requestHeaders(
  response: Awaited<ReturnType<Page['waitForResponse']>>,
): Readonly<Record<string, string>> {
  const forbidden =
    /^(accept-encoding|connection|content-length|cookie|host|origin|referer|sec-.*|user-agent)$/i;
  return Object.fromEntries(
    Object.entries(response.request().headers()).filter(([name]) => !forbidden.test(name)),
  );
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function requestTemplate(
  response: Awaited<ReturnType<Page['waitForResponse']>>,
): BrowserRequestTemplate {
  return {
    url: response.url(),
    headers: requestHeaders(response),
    body: response.request().method() === 'GET' ? {} : postData(response),
  };
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
async function browserListResponse(
  response: Awaited<ReturnType<Page['waitForResponse']>>,
): Promise<BrowserListResponse> {
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    throw new SourceError('parse_changed', 'Browser list response was not valid JSON.', {
      cause: error,
    });
  }
  return {
    url: response.url(),
    status: response.status(),
    requestBody: response.request().method() === 'GET' ? {} : postData(response),
    body,
  };
}

/** 仅接受来源授权的主机。目录另行登记的新入口只能为自己的落地页提供同源接口。 */
function checkBrowserUrl(
  value: string,
  request: SourcePageCollectionRequest,
  pageUrl?: string,
): URL {
  const url = new URL(value);
  const catalogSite =
    url.origin === request.catalogOrigin &&
    (pageUrl === undefined || url.origin === new URL(pageUrl).origin);
  if (!catalogSite && !request.allowedHosts.includes(url.hostname)) {
    const target = pageUrl === undefined ? '官网跳转' : '职位列表接口';
    throw new SourceError('parse_changed', `${target}使用了未授权的域名：${url.hostname}。`);
  }
  return validateOfficialUrl(value, catalogSite ? [url.hostname] : request.allowedHosts);
}

/** 等待官网首次列表请求，区分接口域名变化和真正的响应超时。 */
async function waitForListResponse(
  page: Page,
  request: SourcePageCollectionRequest,
  expectedPage: number,
  expectedOffset: number,
  timeoutMs: number,
): Promise<BrowserCapturedPage> {
  browserDebug('waiting response', request.listEndpointPath, expectedPage, expectedOffset);
  let response = await page
    .waitForResponse(
      (candidate) =>
        new URL(candidate.url()).pathname === request.listEndpointPath &&
        candidate.request().method() === browserListMethod(request.responseShape) &&
        (candidate.status() === 200 || candidate.status() >= 400),
      { timeout: timeoutMs },
    )
    .catch((error: unknown) => {
      if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error;
      // 前端路由可能在文档就绪后再次跳转。
      if (page.url() !== 'about:blank') checkBrowserUrl(page.url(), request);
      throw new SourceError('temporary', '等待官网职位列表响应超时。', { cause: error });
    });
  // 飞书 ATS 偶发连续空 405 后由官网自身重放同一请求；只给至多三次重试一个短窗口，
  // 不匹配不同筛选请求，也不把其他 4xx 或持续失败吞掉。
  if (response.status() === 405) {
    const retryDeadline = Date.now() + Math.min(transientListRetryTimeoutMs, timeoutMs);
    for (
      let attempt = 0;
      response.status() === 405 && attempt < transientListRetryAttempts;
      attempt += 1
    ) {
      const failedResponse = response;
      browserDebug('transient 405, waiting for identical retry', request.listEndpointPath);
      response = await page
        .waitForResponse(
          (candidate) =>
            candidate.url() === failedResponse.url() &&
            candidate.request().method() === failedResponse.request().method() &&
            candidate.request().postData() === failedResponse.request().postData() &&
            (candidate.status() === 200 || candidate.status() >= 400),
          { timeout: Math.max(1, retryDeadline - Date.now()) },
        )
        .catch((error: unknown) => {
          if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error;
          classifyStatus(405, new Headers(failedResponse.headers()));
          throw error;
        });
      browserDebug('identical retry response', response.status(), request.listEndpointPath);
    }
  }
  checkBrowserUrl(response.url(), request, page.url());
  browserDebug('matched response', response.status(), request.listEndpointPath);
  if (response.status() >= 400) classifyStatus(response.status(), new Headers(response.headers()));
  if (Number(response.headers()['content-length']) > request.maximumResponseBytes)
    throw new SourceError('parse_changed', 'Browser list exceeds size limit.');
  const template = requestTemplate(response);
  browserDebug('template headers', Object.keys(template.headers));
  const parsed = await browserListResponse(response);
  if (Buffer.byteLength(JSON.stringify(parsed.body)) > request.maximumResponseBytes)
    throw new SourceError('parse_changed', 'Browser list exceeds size limit.');
  return {
    page: readListResponse(parsed, request, expectedPage, expectedOffset),
    template,
  };
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
async function requestJsonPage(
  page: Page,
  request: SourcePageCollectionRequest,
  template: BrowserRequestTemplate,
  targetPage: number,
  expectedOffset: number,
): Promise<BrowserListPage> {
  // 1、按来源指定间隔串行请求；取消信号结束等待，禁止失败后密集重放。
  if (request.minimumRequestIntervalMs) {
    await delay(request.minimumRequestIntervalMs, undefined, { signal: request.signal });
  }
  await request.beforeRequest?.(request.signal);
  // 2、在当前匿名会话中更新页码和容量，不导出会话凭据。
  checkBrowserUrl(page.url(), request);
  checkBrowserUrl(template.url, request, page.url());
  const target = buildBrowserPageRequest(
    template,
    request.responseShape,
    targetPage,
    expectedOffset,
    request.pageSize,
    request.categoryIds,
  );
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(request.timeoutMs)]);
  const response = await withAbort(signal, () =>
    page.evaluate(
      async ({ target: input, headers, timeoutMs, maximumBytes }) => {
        const result = await fetch(input.url, {
          method: input.method,
          headers,
          signal: AbortSignal.timeout(timeoutMs),
          ...(input.method === 'GET' ? {} : { body: JSON.stringify(input.body) }),
        });
        const retryAfter = result.headers.get('retry-after');
        if (!result.ok)
          return {
            url: result.url,
            status: result.status,
            retryAfter,
            body: null,
            oversized: false,
          };
        const bytes = await result.arrayBuffer();
        if (bytes.byteLength > maximumBytes)
          return {
            url: result.url,
            status: result.status,
            retryAfter,
            body: null,
            oversized: true,
          };
        const text = new TextDecoder().decode(bytes);
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(text);
        } catch {
          // The boundary below reports a provider response change.
        }
        return {
          url: result.url,
          status: result.status,
          body: parsed,
          retryAfter,
          oversized: false,
        };
      },
      {
        target,
        headers: template.headers,
        timeoutMs: request.timeoutMs,
        maximumBytes: request.maximumResponseBytes,
      },
    ),
  );
  browserDebug('replayed JSON response', targetPage, response.status);
  checkBrowserUrl(response.url, request, page.url());
  classifyStatus(
    response.status,
    new Headers(response.retryAfter ? { 'retry-after': response.retryAfter } : {}),
  );
  if (response.oversized)
    throw new SourceError('parse_changed', 'Browser list exceeds size limit.');
  return readListResponse(
    {
      url: target.url,
      status: response.status,
      requestBody: target.body,
      body: response.body,
    },
    request,
    targetPage,
    expectedOffset,
  );
}

/** 在匿名会话中按实际页长采集 JSON 分页，分别记录覆盖和未见判断依据。 */
export async function collectJsonPages(
  page: Page,
  request: SourcePageCollectionRequest,
  options: BrowserSourceOptions,
): Promise<SourcePageCollection> {
  // 1、先监听列表再导航，校验最终页面，日志只保留主机名，不记录查询参数。
  const [firstCapture] = await Promise.all([
    waitForListResponse(page, request, 1, 0, request.timeoutMs),
    page
      .goto(request.url, {
        waitUntil: 'domcontentloaded',
        timeout: options.navigationTimeoutMs ?? request.timeoutMs,
      })
      .then(() => {
        const fromHost = new URL(request.url).hostname;
        const toHost = checkBrowserUrl(page.url(), request).hostname;
        if (fromHost !== toHost)
          logDiagnostic('info', 'browser.source.redirect', {
            sourceKey: request.sourceKey,
            fromHost,
            toHost,
          });
      }),
  ]);
  // 2、异步跳转发生在文档加载和首个列表响应之间时同样需要验证。
  checkBrowserUrl(page.url(), request);
  return collectBrowserList(
    {
      ...request,
      maximumPages: Math.min(request.maximumPages, options.maximumPages ?? 1000),
      pageSampling: request.pageSampling ?? options.pageSampling ?? 'sequential',
    },
    firstCapture.page,
    (number, offset) => requestJsonPage(page, request, firstCapture.template, number, offset),
    () => page.url(),
  );
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function createSessionFactory(
  options: BrowserSourceOptions,
  sharedBrowser?: () => Promise<Browser>,
): BrowserSessionFactory<SourcePageClient> {
  return {
    create(): Promise<BrowserSession<SourcePageClient>> {
      let ownedBrowser: Browser | undefined;
      /** 一次性调用拥有进程，Worker 调用仅借用共享进程。 */
      async function getBrowser(): Promise<Browser> {
        if (sharedBrowser) return sharedBrowser();
        ownedBrowser ??= await launchBrowser(options);
        return ownedBrowser;
      }
      let context: BrowserContext | undefined;
      /** 异步启动可能晚于取消，迟到的上下文也必须归还。 */
      async function openPage(signal: AbortSignal): Promise<Page> {
        const browser = await getBrowser();
        signal.throwIfAborted();
        context ??= await browser.newContext();
        if (signal.aborted) {
          await context.close();
          signal.throwIfAborted();
        }
        return context.newPage();
      }
      const pageClient: SourcePageClient = {
        async snapshot(request) {
          validateOfficialUrl(request.url, request.allowedHosts);
          const page = await openPage(request.signal);
          const response = await page.goto(request.url, {
            waitUntil: 'domcontentloaded',
            timeout: request.timeoutMs,
          });
          if (response) classifyStatus(response.status(), new Headers(response.headers()));
          validateOfficialUrl(page.url(), request.allowedHosts);
          const html = await page.content();
          if (Buffer.byteLength(html) > request.maximumResponseBytes)
            throw new SourceError('parse_changed', 'Browser snapshot exceeds size limit.');
          return { url: page.url(), html, capturedAt: Date.now() };
        },
        async collect(request) {
          validateOfficialUrl(request.url, request.allowedHosts);
          const page = await openPage(request.signal);
          if (request.responseShape === 'dji-moka') return collectDjiPages(page, request, options);
          if (request.responseShape === 'moka-public-jobs') return collectMokaJobs(page, request);
          if (request.responseShape === 'jcet-sap') return collectJcetSap(page, request);
          if (request.responseShape === 'moka-public-page')
            return readMokaPublicPage(page, request);
          if (request.responseShape === 'cxtc-campus') return collectCxtcCampus(page, request);
          if (request.responseShape === '51job-campus-project')
            return collectXymCampus(page, request);
          if (request.responseShape === 'wanxiang-jobs') return collectWanxiangJobs(page, request);
          // 滴滴原始客户端直接返回白名单集合，调试模式也不记录其原始响应或会话参数。
          if (request.responseShape === 'didi-moka' || request.responseShape === 'didi-moka-detail')
            return collectDidiMoka(page, request, options);
          // 快手原始请求可能携带匿名运行时参数，调试模式也不记录其完整请求 URL。
          if (browserDebugEnabled && request.responseShape !== 'kuaishou-jobs') {
            page.on('request', (candidate) => {
              if (candidate.url().includes(request.listEndpointPath))
                browserDebug('request', candidate.method(), request.listEndpointPath);
            });
            page.on('response', (candidate) => {
              if (candidate.url().includes(request.listEndpointPath))
                browserDebug('response', candidate.status(), request.listEndpointPath);
            });
          }
          return request.responseShape === 'kuaishou-jobs'
            ? collectKuaishouPages(page, request, options)
            : collectJsonPages(page, request, options);
        },
      };
      return Promise.resolve({
        page: pageClient,
        async close() {
          try {
            await context?.close();
          } finally {
            await ownedBrowser?.close();
          }
        },
      });
    },
  };
}

/** Worker 拥有浏览器进程；来源请求只拥有隔离上下文。 */
export interface ManagedSourcePageClient extends SourcePageClient {
  close(): Promise<void>;
}

/** 创建按需复用进程的来源客户端；调用方必须在 Worker 退出时关闭。 */
export function createSourcePageClient(
  options: BrowserSourceOptions = {},
): ManagedSourcePageClient {
  let pending: Promise<Browser> | undefined;
  let closed = false;
  let closing: Promise<void> | undefined;
  /** 异步启动前后均重新读取退出状态，不能沿用 await 前的判断。 */
  function assertOpen(): void {
    if (closed) throw new SourceError('temporary', 'Source browser client is closed.');
  }
  /** 1、合并启动；2、断开或启动失败后允许下一请求重建，不重放失败请求。 */
  async function getBrowser(): Promise<Browser> {
    assertOpen();
    if (!pending) {
      const launch = launchBrowser(options);
      pending = launch;
      void launch.then(
        (browser) => {
          browser.on('disconnected', () => {
            if (pending === launch) pending = undefined;
          });
        },
        () => {
          if (pending === launch) pending = undefined;
        },
      );
    }
    const browser = await pending;
    assertOpen();
    if (!browser.isConnected()) {
      pending = undefined;
      throw new SourceError('temporary', 'Source browser disconnected.');
    }
    return browser;
  }
  const client = createPooledSourcePageClient(
    new BrowserPool(createSessionFactory(options, getBrowser)),
  );
  return {
    ...client,
    close(): Promise<void> {
      // 3、先拒绝后续请求，再等待并释放晚到启动；重复退出共享同一清理过程。
      closed = true;
      closing ??= (async () => {
        let browser: Browser | undefined;
        try {
          browser = await pending;
        } catch {
          /* 启动失败时没有需要释放的进程。 */
        }
        await browser?.close();
      })();
      return closing;
    },
  };
}

/** 一次性探测仍按请求关闭进程，不要求既有调用方持有 Worker 生命周期。 */
export function createPlaywrightSourcePageClient(
  options: BrowserSourceOptions = {},
): SourcePageClient {
  return createPooledSourcePageClient(new BrowserPool(createSessionFactory(options)));
}

export { resolveBrowserExecutablePath } from '@jobhunter/common/browser/executable';
