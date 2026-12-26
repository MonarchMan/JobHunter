import {
  PlatformError,
  platformDefinitions,
  type PlatformSession,
} from '@jobhunter/recruitment/platform-contracts';
import { z } from 'zod';
import { recordPlatformRequest } from '../../application/platform-requests.js';
import {
  CdpSessionProvider,
  type PlatformPagePlan,
  type PlatformPageContext,
  type PlatformConnectInput,
} from '../browser/cdp.js';
import type { CdpConnectionManager } from '../browser/cdp-connection.js';
import { BossHttpSession } from './boss.js';
import { BossBrowserSession } from './boss-browser.js';
import { bossPageStateExpression, bossPageStateSchema } from './boss-page-state.js';
import { BossPageLifecycle } from './boss-page-lifecycle.js';
import type { PlatformNetwork } from '../browser/request-pacing.js';
import { cookieSchema } from '../browser/cookies.js';

/** BOSS 直聘内置插件，在独立租约中校验官网目标并建立协议会话。 */
export class BossCdpSessionProvider extends CdpSessionProvider {
  /** 默认独立后台窗口共享登录态；显式 false 保留旧专用标签页供调试。 */
  public constructor(
    options: {
      readonly backgroundWindow?: boolean;
      readonly requestIntervalMs?: number;
      readonly network?: PlatformNetwork;
      readonly connections?: CdpConnectionManager;
    } = {},
  ) {
    super(
      'boss',
      options.backgroundWindow ?? true,
      options.requestIntervalMs,
      options.connections,
      options.network,
    );
  }
  /** 固定BOSS 直聘允许的搜索入口、页面范围及观察周期。 */
  protected override plan(input: PlatformConnectInput): PlatformPagePlan {
    // 1、从插件描述取官网入口，显式关键词只加入搜索页地址。
    const { entryUrl } = platformDefinitions.boss;
    // 2、同一会话只观察本次选定的官网页面。
    return {
      entryUrl: input.search
        ? entryUrl + '?query=' + encodeURIComponent(input.search.keyword)
        : entryUrl,
      keepObservation: true,
      acceptsTarget: (url) => url.origin === 'https://www.zhipin.com',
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
      ownedTarget,
      ownedEntryUrl,
      call,
      openOwnedPage,
      observation,
    } = context;
    const browserMode = (input.acquisitionMode ?? platformDefinitions.boss.modes[0]) === 'browser';
    // 2、按本站协议准备会话，交回统一的采集用例。
    // 3、BOSS 两种传输共用只读页面探针，生命周期不接触凭据或正文。
    const lifecycle = new BossPageLifecycle({
      allowInitialNavigation: !!ownedTarget,
      inspectPage: async (operationSignal) => {
        const result = z
          .object({ result: z.object({ value: bossPageStateSchema }) })
          .parse(
            await call(
              'Runtime.evaluate',
              { expression: bossPageStateExpression, returnByValue: true },
              attached.sessionId,
              operationSignal,
            ),
          );
        return result.result.value;
      },
    });
    if (browserMode) {
      if (targetUrl.pathname !== '/web/geek/jobs') throw new PlatformError('session_unavailable');
      // 3.a、BOSS 默认浏览器模式不读 Cookie；仅观察当前页固定端点。
      const browser = new BossBrowserSession({
        sessionId: attached.sessionId,
        pacer: this.pacer,
        ...(input.search ? { searchKeyword: input.search.keyword } : {}),
        activateForNext: !(ownedTarget && this.backgroundWindow),
        ...(ownedTarget ? { initialNavigationUrl: ownedEntryUrl } : {}),
        lifecycle,
        call: (method, params, operationSignal) =>
          call(method, params, attached.sessionId, operationSignal),
        loadNext: async (lastJobId, operationSignal) => {
          // 3.a.i、后台页可能推迟原生滚动事件；仅对当前列表执行一次正常滚动并显式派发事件。
          if (!/^[\w~-]{1,512}$/.test(lastJobId)) throw new PlatformError('session_unavailable');
          const result = await call(
            'Runtime.evaluate',
            {
              expression: `(() => { if (location.origin !== "https://www.zhipin.com" || location.pathname !== "/web/geek/jobs") return false; const path = ${JSON.stringify(`/job_detail/${lastJobId}.html`)}; const last = [...document.querySelectorAll('a[href]')].find(a => { const u = new URL(a.href, location.href); return u.origin === location.origin && u.pathname === path && a.getClientRects().length > 0; }); if (!last) return false; window.scrollTo(0, 0); window.scrollTo(0, document.body.scrollHeight); window.dispatchEvent(new Event('scroll')); return true; })()`,
              returnByValue: true,
            },
            attached.sessionId,
            operationSignal,
          );
          if (!z.object({ result: z.object({ value: z.literal(true) }) }).safeParse(result).success)
            throw new PlatformError('session_unavailable', null, 'next_page_control_unavailable');
        },
        clickJob: async (jobId, operationSignal) => {
          if (!/^[\w~-]{1,512}$/.test(jobId)) throw new PlatformError('session_unavailable');
          // 3.a.i、只触发本批职位链接的普通点击，不执行官网私有方法或安全脚本。
          const result = z.object({ result: z.object({ value: z.literal(true) }) }).safeParse(
            await call(
              'Runtime.evaluate',
              {
                expression: `(() => { if (location.origin !== "https://www.zhipin.com" || location.pathname !== "/web/geek/jobs") return false; const path = ${JSON.stringify(`/job_detail/${jobId}.html`)}; const link = [...document.querySelectorAll('a[href]')].find(a => { const u = new URL(a.href, location.href); return u.origin === location.origin && u.pathname === path && a.getClientRects().length > 0; }); if (!link) return false; link.click(); return true; })()`,
                returnByValue: true,
              },
              attached.sessionId,
              operationSignal,
            ),
          );
          if (!result.success)
            throw new PlatformError('session_unavailable', null, 'job_link_unavailable');
        },
      });
      observation.session = browser;
      observation.onEvent = (message) => {
        browser.accept(message);
      };
      observation.clearObservation = () => {
        observation.onEvent = undefined;
        browser.disconnect();
      };
      await call('Page.enable', {}, attached.sessionId);
      await call(
        'Network.enable',
        {
          maxTotalBufferSize: 4 * 1024 * 1024,
          maxResourceBufferSize: 2 * 1024 * 1024,
          maxPostDataSize: 32_768,
        },
        attached.sessionId,
      );
      await openOwnedPage('list');
    } else {
      // 3.b、HTTP 只保留文档导航观察，不监听职位正文；先监听再打开专用页。
      observation.onEvent = (raw) => {
        const event = z
          .object({ sessionId: z.string().optional(), method: z.string(), params: z.unknown() })
          .safeParse(raw);
        if (
          !event.success ||
          event.data.sessionId !== attached.sessionId ||
          event.data.method !== 'Page.frameNavigated'
        )
          return;
        const frame = z
          .object({
            frame: z.object({ parentId: z.string().optional(), url: z.string().optional() }),
          })
          .safeParse(event.data.params);
        if (frame.success && !frame.data.frame.parentId) lifecycle.navigate(frame.data.frame.url);
      };
      observation.clearObservation = () => {
        observation.onEvent = undefined;
        lifecycle.disconnect();
      };
      await call('Page.enable', {}, attached.sessionId);
      await openOwnedPage();
      // 3.b.i、页面正常与模板共同就绪，跨导航的资源读取结果不能交付。
      let url: string | undefined;
      const epoch = await lifecycle.waitReady(signal, {
        timeoutMs: 60_000,
        available: async (operationSignal) => {
          const evaluated = z.object({ result: z.object({ value: z.string() }) }).safeParse(
            await call(
              'Runtime.evaluate',
              {
                expression:
                  'JSON.stringify(performance.getEntriesByType("resource").map(x=>x.name).filter(x=>{try{const u=new URL(x);return u.origin==="https://www.zhipin.com"&&u.pathname==="/wapi/zpgeek/pc/recommend/job/list.json"}catch{return false}}))',
                returnByValue: true,
              },
              attached.sessionId,
              operationSignal,
            ),
          );
          if (evaluated.success)
            url = z.array(z.string()).parse(JSON.parse(evaluated.data.result.value)).at(-1);
          return url !== undefined;
        },
      });
      if (!url) throw new PlatformError('session_unavailable', null, 'list_response_timeout');
      const cookieResult = z
        .object({ cookies: z.array(cookieSchema).max(200) })
        .parse(
          await call(
            'Network.getCookies',
            { urls: [url, 'https://www.zhipin.com/wapi/zpgeek/job/detail.json'] },
            attached.sessionId,
          ),
        );
      lifecycle.assertCurrent(epoch);
      lifecycle.lock();
      observation.session = new BossHttpSession({
        network: this.pacer,
        cookies: cookieResult.cookies,
        observedListUrl: url,
        lifecycle,
        ...(ownedTarget
          ? {
              renewContext: async (jobId: string, operationSignal: AbortSignal) => {
                // 3.b.iv、只对自建正常职位页点击本批失败职位；不读取浏览器响应或操作验证。
                if (!/^[\w~-]{1,512}$/.test(jobId))
                  throw new PlatformError('session_unavailable', null, 'job_link_unavailable');
                const contextEpoch = await lifecycle.waitReady(operationSignal, {
                  timeoutMs: 20_000,
                });
                await this.pacer.run(operationSignal, async () => {
                  lifecycle.assertCurrent(contextEpoch);
                  const result = z.object({ result: z.object({ value: z.boolean() }) }).parse(
                    await call(
                      'Runtime.evaluate',
                      {
                        expression: `(() => { if (location.origin !== "https://www.zhipin.com" || location.pathname !== "/web/geek/jobs") return false; const path = ${JSON.stringify(`/job_detail/${jobId}.html`)}; const link = [...document.querySelectorAll('a[href]')].find(a => { const u = new URL(a.href, location.href); return u.origin === location.origin && u.pathname === path && a.getClientRects().length > 0; }); if (!link) return false; link.click(); return true; })()`,
                        returnByValue: true,
                      },
                      attached.sessionId,
                      operationSignal,
                    ),
                  );
                  if (!result.result.value)
                    throw new PlatformError('session_unavailable', null, 'job_link_unavailable');
                  recordPlatformRequest('detail');
                });
                // 允许官网自行经过一次检查页并返回，绝不点击验证控件。
                await lifecycle.waitReady(operationSignal, { timeoutMs: 20_000 });
                lifecycle.assertCurrent();
              },
            }
          : {}),
        readContext: async (requestSignal) => {
          const contextEpoch = await lifecycle.waitReady(requestSignal, { timeoutMs: 20_000 });
          // 3.b.i、每次读取前重新确认原目标仍为 BOSS 同源页，禁止跨站取凭据。
          const currentTargets = z
            .object({
              targetInfos: z.array(
                z.object({
                  targetId: z.string(),
                  type: z.string(),
                  url: z.string(),
                }),
              ),
            })
            .parse(await call('Target.getTargets', {}, undefined, requestSignal));
          const current = currentTargets.targetInfos.find(
            (item) => item.targetId === target.targetId && item.type === 'page',
          );
          if (!current || new URL(current.url).origin !== 'https://www.zhipin.com')
            throw new PlatformError('session_unavailable');
          const temporary = z
            .object({ sessionId: z.string() })
            .parse(
              await call(
                'Target.attachToTarget',
                { targetId: target.targetId, flatten: true },
                undefined,
                requestSignal,
              ),
            );
          try {
            // 3.b.ii、仅只读页面普通认证字段，不调用官网函数或操作 DOM。
            const evaluatedToken = z
              .object({ result: z.object({ value: z.string().min(1).max(8_192) }) })
              .parse(
                await call(
                  'Runtime.evaluate',
                  {
                    expression:
                      'location.origin === "https://www.zhipin.com" && typeof window._PAGE?.token === "string" ? window._PAGE.token.split("|")[0] : null',
                    returnByValue: true,
                  },
                  temporary.sessionId,
                  requestSignal,
                ),
              );
            const refreshed = z
              .object({ cookies: z.array(cookieSchema).max(200) })
              .parse(
                await call(
                  'Network.getCookies',
                  { urls: [url, 'https://www.zhipin.com/wapi/zpgeek/job/detail.json'] },
                  temporary.sessionId,
                  requestSignal,
                ),
              );
            requestSignal.throwIfAborted();
            lifecycle.assertCurrent(contextEpoch);
            return {
              cookies: refreshed.cookies,
              token: evaluatedToken.result.value,
            };
          } catch (error) {
            lifecycle.assertCurrent(contextEpoch);
            throw error instanceof PlatformError ? error : new PlatformError('session_unavailable');
          } finally {
            // 3.b.iii、取消后也释放临时 attach，不关闭用户授权的底层连接。
            await call(
              'Target.detachFromTarget',
              { sessionId: temporary.sessionId },
              undefined,
              AbortSignal.timeout(5_000),
            ).catch(() => undefined);
          }
        },
      });
    }
    return observation.session;
  }
}
