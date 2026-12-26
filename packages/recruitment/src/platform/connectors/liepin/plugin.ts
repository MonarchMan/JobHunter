import {
  PlatformError,
  platformDefinitions,
  type PlatformSession,
} from '@jobhunter/recruitment/platform-contracts';
import { z } from 'zod';
import {
  CdpSessionProvider,
  type PlatformPagePlan,
  type PlatformPageContext,
  type PlatformConnectInput,
} from '../browser/cdp.js';
import type { CdpConnectionManager } from '../browser/cdp-connection.js';
import {
  LiepinRecommendationHttpSession,
  liepinCookieHeader,
  liepinRequestHeaders,
} from './liepin.js';
import { liepinVerificationError } from './liepin-verification.js';
import { LiepinBrowserNavigation } from './liepin-browser.js';
import type { PlatformNetwork } from '../browser/request-pacing.js';
import { cookieSchema } from '../browser/cookies.js';

/** 猎聘内置插件，在独立租约中校验官网目标并建立协议会话。 */
export class LiepinCdpSessionProvider extends CdpSessionProvider {
  /** 固定猎聘学生首页协议，不接受任意站点或搜索模板。 */
  public constructor(
    options: {
      readonly requestIntervalMs?: number;
      readonly connections?: CdpConnectionManager;
      readonly network?: PlatformNetwork | undefined;
    } = {},
  ) {
    super('liepin', true, options.requestIntervalMs, options.connections, options.network);
  }
  /** 固定猎聘允许的搜索入口、页面范围及观察周期。 */
  protected override plan(input: PlatformConnectInput): PlatformPagePlan {
    // 1、按搜索条件选择官网入口，以插件默认模式决定是否保留观察器。
    const { entryUrl, modes } = platformDefinitions.liepin;
    // 2、同一会话只观察本次选定的官网页面。
    return {
      entryUrl: input.search
        ? 'https://www.liepin.com/zhaopin/?key=' + encodeURIComponent(input.search.keyword)
        : entryUrl,
      keepObservation: (input.acquisitionMode ?? modes[0]) === 'browser',
      acceptsTarget: (url) =>
        input.search
          ? url.origin === 'https://www.liepin.com' && url.pathname === '/zhaopin/'
          : url.origin === 'https://c.liepin.com' && url.pathname === '/',
    };
  }
  /** 完成页面授权后的本站初始化，并将部分会话立即纳入租约清理。 */
  protected override async open(context: PlatformPageContext): Promise<PlatformSession> {
    // 1、使用当前租约的页面和观察器，限制事件作用域。
    const {
      input,
      signal,
      attached,
      target,
      targetUrl,
      ownedEntryUrl,
      call,
      openOwnedPage,
      createOwnedPage,
      observation,
      gateSignal,
      reportGate,
    } = context;
    const liepinBrowserMode =
      (input.acquisitionMode ?? platformDefinitions.liepin.modes[0]) === 'browser';
    // 2、按本站协议准备会话，交回统一的采集用例。
    if (liepinBrowserMode && input.search) {
      // 3.a、保留搜索页的官网分页状态，详情在另一后台窗口读取。
      const observePage = async (
        sessionId: string,
        targetId: string,
      ): Promise<LiepinBrowserNavigation> => {
        await call('Page.enable', {}, sessionId);
        await call(
          'Network.enable',
          {
            maxTotalBufferSize: 4 * 1024 * 1024,
            maxResourceBufferSize: 2 * 1024 * 1024,
            maxPostDataSize: 20_000,
          },
          sessionId,
        );
        return new LiepinBrowserNavigation({
          sessionId,
          pacer: this.pacer,
          gateSignal,
          onGate: (error) => {
            reportGate(targetId, error);
          },
          call: (method, params, operationSignal) =>
            call(method, params, sessionId, operationSignal),
        });
      };
      const browser = await observePage(attached.sessionId, target.targetId);
      observation.onEvent = (message) => {
        browser.accept(message);
      };
      observation.clearObservation = () => {
        observation.onEvent = undefined;
        browser.disconnect();
      };
      const keyword = input.search.keyword;
      const endpoint = 'https://api-c.liepin.com/api/com.liepin.searchfront4c.pc-search-job';
      const first = await browser.read(ownedEntryUrl, signal, { endpoint, keyword, page: 0 });
      if (!first.template) throw new PlatformError('parse_changed', null, 'template');
      gateSignal.throwIfAborted();
      const ownedDetailTarget = await createOwnedPage('detail');
      const detailAttached = z
        .object({ sessionId: z.string() })
        .parse(await call('Target.attachToTarget', { targetId: ownedDetailTarget, flatten: true }));
      const detailPage = await observePage(detailAttached.sessionId, ownedDetailTarget);
      observation.onEvent = (message) => {
        browser.accept(message);
        detailPage.accept(message);
      };
      const clearSearchObservation = observation.clearObservation;
      observation.clearObservation = () => {
        clearSearchObservation();
        detailPage.disconnect();
      };
      let firstResponse: Response | undefined = first.response;
      let page = 1;
      observation.session = new LiepinRecommendationHttpSession({
        expectedKeyword: keyword,
        template: { url: endpoint, body: first.template },
        browserResponse: async (url, list, operationSignal) => {
          gateSignal.throwIfAborted();
          if (!list) return (await detailPage.read(url, operationSignal)).response;
          if (firstResponse) {
            const response = firstResponse;
            firstResponse = undefined;
            return response;
          }
          // 3.a.i、在原搜索页点击分页按钮或滚动职位列表，等待同词同页的真实响应。
          const result = await browser.read(ownedEntryUrl, operationSignal, {
            endpoint,
            keyword,
            page,
          });
          page += 1;
          return result.response;
        },
      });
    } else {
      // 3.a、只观察所选搜索或推荐协议，后续 HTTP 借用 Cookie 而不持续操作页面。
      const observed = new Promise<PlatformSession>((resolve, reject) => {
        observation.rejectObservation = () => {
          reject(new PlatformError('session_unavailable', null, 'template_required'));
        };
        observation.onEvent = (raw) => {
          const event = z
            .object({
              sessionId: z.string(),
              method: z.string(),
              params: z.object({
                frame: z.object({ url: z.string(), parentId: z.string().optional() }).optional(),
                request: z
                  .object({
                    method: z.string(),
                    url: z.string(),
                    headers: z.record(z.string(), z.string()),
                    postData: z.string().max(20000).optional(),
                  })
                  .optional(),
              }),
            })
            .safeParse(raw);
          if (!event.success || event.data.sessionId !== attached.sessionId) return;
          const { frame } = event.data.params;
          if (event.data.method === 'Page.frameNavigated' && frame && !frame.parentId) {
            const url = URL.parse(frame.url);
            const failure = url && liepinVerificationError(url, null);
            if (failure) reject(failure);
          }
          if (event.data.method !== 'Network.requestWillBeSent') return;
          const request = event.data.params.request;
          if (
            request?.method !== 'POST' ||
            request.url !==
              (input.search
                ? 'https://api-c.liepin.com/api/com.liepin.searchfront4c.pc-search-job'
                : 'https://api-c.liepin.com/api/com.liepin.csearch.home-recommend-job-new') ||
            !request.postData
          )
            return;
          try {
            const headers = liepinRequestHeaders(request.headers);
            const session = new LiepinRecommendationHttpSession({
              network: this.pacer,
              ...(input.search ? { expectedKeyword: input.search.keyword } : {}),
              template: { url: request.url, body: request.postData },
              readHeaders: async (url, operationSignal) => {
                // 3.a.i、所选页离开固定入口或改词后，不借用其他标签或沿用旧 Cookie。
                const current = z
                  .object({
                    targetInfos: z.array(z.object({ targetId: z.string(), url: z.string() })),
                  })
                  .parse(await call('Target.getTargets', {}, undefined, operationSignal));
                const page = current.targetInfos.find((item) => item.targetId === target.targetId);
                const currentUrl = page && URL.parse(page.url);
                const gate = currentUrl && liepinVerificationError(currentUrl, null);
                if (gate) throw gate;
                if (
                  currentUrl?.origin !== targetUrl.origin ||
                  currentUrl.pathname !== targetUrl.pathname ||
                  (input.search && currentUrl.searchParams.get('key') !== input.search.keyword)
                )
                  throw new PlatformError('session_unavailable');
                const temporary = z
                  .object({ sessionId: z.string() })
                  .parse(
                    await call(
                      'Target.attachToTarget',
                      { targetId: target.targetId, flatten: true },
                      undefined,
                      operationSignal,
                    ),
                  );
                try {
                  const result = z
                    .object({ cookies: z.array(cookieSchema).max(200) })
                    .parse(
                      await call(
                        'Network.getCookies',
                        { urls: [url] },
                        temporary.sessionId,
                        operationSignal,
                      ),
                    );
                  operationSignal.throwIfAborted();
                  const cookie = liepinCookieHeader(result.cookies, url, Date.now());
                  if (!cookie) throw new PlatformError('session_unavailable');
                  return { ...headers, cookie };
                } finally {
                  await call(
                    'Target.detachFromTarget',
                    { sessionId: temporary.sessionId },
                    undefined,
                    AbortSignal.timeout(5000),
                  ).catch(() => undefined);
                }
              },
            });
            observation.onEvent = undefined;
            resolve(session);
          } catch {
            reject(new PlatformError('parse_changed'));
          }
        };
      });
      void observed.catch(() => undefined);
      await call('Page.enable', {}, attached.sessionId);
      await call('Network.enable', { maxPostDataSize: 20_000 }, attached.sessionId);
      await openOwnedPage();
      observation.session = await observed;
    }
    return observation.session;
  }
}
