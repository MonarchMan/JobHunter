import { resolveBrowserExecutablePath } from '@jobhunter/common/browser/executable';
import type { Browser, BrowserContext, Page } from 'playwright';
import {
  BrowserPool,
  type BrowserSession,
  type BrowserSessionFactory,
  createPooledSourcePageClient,
} from '../sources/shared/browser/browser-pool.js';
import {
  SourceError,
  classifyStatus,
  validateOfficialUrl,
  type SourcePageClient,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { resolveBrowserCollector } from '../sources/browser-collectors.js';
import {
  runBrowserRequest,
  type BrowserCollectionOptions,
  type BrowserPageSession,
} from '../sources/shared/browser/collector.js';

export { resolveBrowserExecutablePath };
export { collectJsonPages } from '../sources/browser-json-collector.js';
export {
  buildBrowserPageRequest,
  shouldReplayFirstPage,
  type BrowserRequestTemplate,
  type BrowserPageRequest,
} from '../sources/catalog/browser-json.js';

/** 宿主掌握浏览器启动参数与每次采集的页面预算。 */
export interface BrowserSourceOptions extends BrowserCollectionOptions {
  readonly headless?: boolean;
  readonly executablePath?: string;
}

/** 浏览器池首次请求会话时才加载 Playwright，宿主注册来源时无需初始化浏览器依赖。 */
async function launchBrowser(options: BrowserSourceOptions): Promise<Browser> {
  const { chromium } = await import('playwright');
  const executablePath = resolveBrowserExecutablePath(options);
  return chromium.launch({
    headless: options.headless ?? true,
    ...(executablePath ? { executablePath } : {}),
  });
}

/** 宿主内部的匿名资源，禁止把页面对象传入同步用例。 */
interface PortalSession {
  readonly session: BrowserPageSession;
  openPage(signal: AbortSignal, retain?: boolean): Promise<Page>;
  readonly close: () => Promise<void>;
}

/** 单个匿名门户拥有独立上下文；仅固定客户端模式留用页面，DOM 模式每次新开。 */
function createPortal(
  options: BrowserSourceOptions,
  sharedBrowser?: () => Promise<Browser>,
): PortalSession {
  let ownedBrowser: Browser | undefined;
  let context: BrowserContext | undefined;
  let retained: Page | undefined;
  const session: BrowserPageSession = {};
  return {
    session,
    async openPage(signal: AbortSignal, retain = false): Promise<Page> {
      signal.throwIfAborted();
      if (retain && retained) {
        if (retained.isClosed()) throw new SourceError('temporary', 'Browser session ended.');
        return retained;
      }
      // 取消可能早于启动完成，迟到的进程和上下文仍须归还。
      if (!context) {
        const browser = sharedBrowser
          ? await sharedBrowser()
          : (ownedBrowser = await launchBrowser(options));
        if (signal.aborted) {
          await ownedBrowser?.close();
          signal.throwIfAborted();
        }
        context = await browser.newContext({
          userAgent: 'Chrome/159.0.0.0',
        });
        if (signal.aborted) {
          await context.close();
          signal.throwIfAborted();
        }
      }
      const page = await context.newPage();
      signal.throwIfAborted();
      if (retain) retained = page;
      return page;
    },
    async close(): Promise<void> {
      try {
        await context?.close();
      } finally {
        await ownedBrowser?.close();
      }
    },
  };
}

/** 浏览器池仍逐操作调度；只有明确支持复用的协议才将资源归属提升到本轮同步。 */
function createSessionFactory(
  options: BrowserSourceOptions,
  sharedBrowser?: () => Promise<Browser>,
): BrowserSessionFactory<SourcePageClient> {
  type Scope = NonNullable<SourcePageCollectionRequest['syncScope']>;
  const runs = new WeakMap<Scope, Map<string, PortalSession>>();
  /** 同一来源可能包含多个专题；不能只按域名或公司合并租户。 */
  function portalFor(scope: Scope, request: SourcePageCollectionRequest): PortalSession {
    if (scope.disposed) throw new SourceError('temporary', 'Browser sync scope ended.');
    let portals = runs.get(scope);
    if (!portals) {
      portals = new Map();
      runs.set(scope, portals);
    }
    const url = new URL(request.url);
    const key = JSON.stringify([request.rateLimitKey, request.sourceKey, url.origin, url.pathname]);
    let portal = portals.get(key);
    if (!portal) {
      portal = createPortal(options, sharedBrowser);
      portals.set(key, portal);
      scope.defer(portal.close);
    }
    return portal;
  }
  return {
    create(): Promise<BrowserSession<SourcePageClient>> {
      const single = createPortal(options, sharedBrowser);
      const pageClient: SourcePageClient = {
        async snapshot(request) {
          validateOfficialUrl(request.url, request.allowedHosts);
          const page = await single.openPage(request.signal);
          return runBrowserRequest(request, request.signal, async () => {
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
          });
        },
        async collect(request) {
          // 1、先校验来源和协议，拒绝未知请求时不触碰浏览器。
          validateOfficialUrl(request.url, request.allowedHosts);
          const collect = resolveBrowserCollector(request.responseShape);
          // 2、滴滴实习通过同一客户端依次取列表和详情，普通 Moka 网页只复用上下文。
          const retain =
            request.sourceKey === 'didi.intern' &&
            (request.responseShape === 'didi-moka' || request.responseShape === 'didi-moka-detail');
          if (
            request.syncScope &&
            !request.probe &&
            (retain || request.responseShape === 'moka-public-page')
          ) {
            const portal = portalFor(request.syncScope, request);
            const page = await portal.openPage(request.signal, retain);
            return collect(page, request, options, retain ? portal.session : undefined);
          }
          return collect(await single.openPage(request.signal), request, options);
        },
      };
      return Promise.resolve({ page: pageClient, close: single.close });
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
    // 每线程最多两个隔离浏览器操作，慢站点等待翻页时给另一来源留出会话空间。
    new BrowserPool(createSessionFactory(options, getBrowser), { maxConcurrency: 2 }),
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
