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
} from '@jobhunter/recruitment/source-contracts';
import { resolveBrowserCollector } from '../sources/browser-collectors.js';
import type { BrowserCollectionOptions } from '../sources/shared/browser/collector.js';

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

/** 每次请求有独立上下文。一次性探测拥有进程，Worker 请求只借用共享进程。 */
function createSessionFactory(
  options: BrowserSourceOptions,
  sharedBrowser?: () => Promise<Browser>,
): BrowserSessionFactory<SourcePageClient> {
  return {
    create(): Promise<BrowserSession<SourcePageClient>> {
      let ownedBrowser: Browser | undefined;
      let context: BrowserContext | undefined;
      /** 异步启动可能晚于取消，迟到的上下文或独占进程也必须归还。 */
      async function openPage(signal: AbortSignal): Promise<Page> {
        signal.throwIfAborted();
        const browser = sharedBrowser
          ? await sharedBrowser()
          : (ownedBrowser ??= await launchBrowser(options));
        if (signal.aborted) {
          await ownedBrowser?.close();
          signal.throwIfAborted();
        }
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
          // 1、先校验来源和协议，拒绝未知请求时不触碰浏览器。
          validateOfficialUrl(request.url, request.allowedHosts);
          const collect = resolveBrowserCollector(request.responseShape);
          // 2、站点驱动只在本次隔离页面内处理列表或详情。
          return collect(await openPage(request.signal), request, options);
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
