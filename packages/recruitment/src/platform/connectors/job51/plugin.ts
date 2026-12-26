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
import { Job51HttpSession } from './job51.js';
import { Job51RequestObserver } from './job51-observer.js';
import type { PlatformNetwork } from '../browser/request-pacing.js';

/** 前程无忧内置插件，在独立租约中校验官网目标并建立协议会话。 */
export class Job51CdpSessionProvider extends CdpSessionProvider {
  public constructor(
    options: {
      readonly requestIntervalMs?: number;
      readonly network?: PlatformNetwork;
      readonly connections?: CdpConnectionManager;
    } = {},
  ) {
    super('51job', true, options.requestIntervalMs, options.connections, options.network);
  }
  /** 固定前程无忧允许的搜索入口、页面范围及观察周期。 */
  protected override plan(input: PlatformConnectInput): PlatformPagePlan {
    // 1、从插件描述取官网搜索页入口。
    const { entryUrl } = platformDefinitions['51job'];
    // 2、同一会话只观察本次选定的官网页面。
    return {
      entryUrl: input.search
        ? entryUrl + '?keyword=' + encodeURIComponent(input.search.keyword)
        : entryUrl,
      keepObservation: true,
      acceptsTarget: (url) =>
        url.origin === 'https://we.51job.com' && url.pathname === '/pc/search',
    };
  }
  /** 完成页面授权后的本站初始化，并将部分会话立即纳入租约清理。 */
  protected override async open(context: PlatformPageContext): Promise<PlatformSession> {
    // 1、使用当前租约的页面和观察器，限制事件作用域。
    const { input, attached, ownedTarget, call, openOwnedPage, observation } = context;
    const browserMode =
      (input.acquisitionMode ?? platformDefinitions['51job'].modes[0]) === 'browser';
    // 2、按本站协议准备会话，交回统一的采集用例。
    // 3.a、仅自建页可在显式下一批时点击一次官网分页；借用页仍由用户操作。
    const session = new Job51HttpSession({
      network: this.pacer,
      browserMode,
      ...(input.search ? { expectedKeyword: input.search.keyword } : {}),
      ...(ownedTarget
        ? {
            loadNextPage: async (currentPage: number, operationSignal: AbortSignal) => {
              const expression = `(() => {
                      if (location.origin !== 'https://we.51job.com' || location.pathname !== '/pc/search') return false;
                      const pagers = document.querySelectorAll('.el-pagination');
                      if (pagers.length !== 1) return false;
                      const active = pagers[0].querySelectorAll('.el-pager .number.active');
                      const next = pagers[0].querySelector('button.btn-next');
                      if (active.length !== 1 || active[0].textContent?.trim() !== '${String(currentPage)}' || !(next instanceof HTMLButtonElement) || next.disabled) return false;
                      next.click();
                      return true;
                    })()`;
              const result = z
                .object({ result: z.object({ value: z.boolean() }) })
                .parse(
                  await call(
                    'Runtime.evaluate',
                    { expression, returnByValue: true },
                    attached.sessionId,
                    operationSignal,
                  ),
                );
              if (!result.result.value)
                throw new PlatformError('session_unavailable', null, 'template_required');
            },
          }
        : {}),
    });
    observation.session = session;
    const observer = new Job51RequestObserver(attached.sessionId, session, async (requestId) => {
      const response = z
        .object({ body: z.string().max(4 * 1024 * 1024), base64Encoded: z.boolean() })
        .parse(
          await call(
            'Network.getResponseBody',
            { requestId },
            attached.sessionId,
            AbortSignal.timeout(5_000),
          ),
        );
      const bytes = Buffer.from(response.body, response.base64Encoded ? 'base64' : 'utf8');
      if (bytes.length > 2 * 1024 * 1024)
        throw new PlatformError('parse_changed', null, 'body_limit');
      return bytes.toString('utf8');
    });
    observation.onEvent = (message) => {
      observer.accept(message);
    };
    observation.clearObservation = () => {
      observation.onEvent = undefined;
      observer.clear();
    };
    await call(
      'Network.enable',
      browserMode
        ? { maxTotalBufferSize: 8 * 1024 * 1024, maxResourceBufferSize: 2 * 1024 * 1024 }
        : {},
      attached.sessionId,
    );
    await openOwnedPage(browserMode ? 'list' : 'navigation');
    return observation.session;
  }
}
