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
import type { PlatformNetwork } from '../browser/request-pacing.js';
import { ZhilianCampusHttpSession } from './zhilian-recommend.js';
import { ZhilianSearchHttpSession } from './zhilian-search.js';
import { zhilianSessionFromHome, zhilianHomeSearchSchema } from './zhilian-home.js';

/** 智联招聘内置插件，在独立租约中校验官网目标并建立协议会话。 */
export class ZhilianCdpSessionProvider extends CdpSessionProvider {
  public constructor(
    options: {
      readonly requestIntervalMs?: number;
      readonly connections?: CdpConnectionManager;
      readonly network?: PlatformNetwork | undefined;
    } = {},
  ) {
    super('zhilian', true, options.requestIntervalMs, options.connections, options.network);
  }
  /** 固定智联招聘允许的搜索入口、页面范围及观察周期。 */
  protected override plan(input: PlatformConnectInput): PlatformPagePlan {
    // 1、在借用页面前拒绝不支持的输入组合。
    const { entryUrl } = platformDefinitions.zhilian;
    if (!input.targetId && !zhilianHomeSearchSchema.safeParse(input.search).success)
      throw new PlatformError('session_unavailable', null, 'query_required');
    // 2、同一会话只观察本次选定的官网页面。
    return {
      entryUrl: entryUrl,
      keepObservation: false,
      acceptsTarget: (url) =>
        (url.origin === 'https://www.zhaopin.com' && url.pathname === '/jobs') ||
        (url.origin === 'https://xiaoyuan.zhaopin.com' && url.pathname === '/recommend'),
    };
  }
  /** 完成页面授权后的本站初始化，并将部分会话立即纳入租约清理。 */
  protected override async open(context: PlatformPageContext): Promise<PlatformSession> {
    // 1、使用当前租约的页面和观察器，限制事件作用域。
    const { input, attached, targetUrl, call, openOwnedPage, observation } = context;
    const homeSearch = !input.targetId;
    const social = targetUrl.origin === 'https://www.zhaopin.com' && targetUrl.pathname === '/jobs';
    // 2、按本站协议准备会话，交回统一的采集用例。
    const observed = new Promise<PlatformSession>((resolve, reject) => {
      let listTemplate: { url: string; headers: Record<string, string>; body: string } | undefined;
      let detailTemplate: { url: string; headers: Record<string, string> } | undefined;
      observation.rejectObservation = () => {
        reject(
          new PlatformError(
            'session_unavailable',
            null,
            homeSearch ? 'auth_context_missing' : null,
          ),
        );
      };
      observation.onEvent = (raw) => {
        const event = z
          .object({
            sessionId: z.string().optional(),
            method: z.string().optional(),
            params: z
              .object({
                request: z
                  .object({
                    method: z.string(),
                    url: z.string(),
                    headers: z.record(z.string(), z.string()),
                    postData: z.string().optional(),
                  })
                  .optional(),
              })
              .optional(),
          })
          .safeParse(raw);
        if (
          !event.success ||
          event.data.sessionId !== attached.sessionId ||
          event.data.method !== 'Network.requestWillBeSent'
        )
          return;
        const request = event.data.params?.request;
        if (!request) return;
        const url = new URL(request.url);
        if (social) {
          if (url.origin !== 'https://fe-api.zhaopin.com') return;
          if (homeSearch && input.search) {
            // 3.a、首页请求提供认证，不等待浏览器搜索和详情，不读取响应正文。
            try {
              const session = zhilianSessionFromHome(request, input.search, 0, this.pacer);
              if (session) {
                observation.onEvent = undefined;
                resolve(session);
              }
            } catch {
              // 首页可能先发出不完整请求，继续等待独立通过校验的下一事件。
            }
            return;
          }
          try {
            if (request.method === 'POST' && url.pathname === '/c/i/search/positions') {
              if (!request.postData || Buffer.byteLength(request.postData, 'utf8') > 32768)
                throw new Error('Invalid body');
              if (
                !z.object({ pageIndex: z.literal(1) }).safeParse(JSON.parse(request.postData))
                  .success
              )
                return;
              // 3.a、首次首页模板固定筛选，不让后续页面请求替换工作集。
              listTemplate ??= {
                url: request.url,
                headers: request.headers,
                body: request.postData,
              };
            } else if (request.method === 'GET' && url.pathname === '/c/i/jobs/position-detailv3') {
              detailTemplate ??= { url: request.url, headers: request.headers };
            } else return;
            if (listTemplate && detailTemplate) {
              const session = new ZhilianSearchHttpSession({
                network: this.pacer,
                templates: { list: listTemplate, detail: detailTemplate },
              });
              observation.onEvent = undefined;
              resolve(session);
            }
          } catch {
            observation.rejectObservation?.();
          }
          return;
        }
        if (request.method !== 'POST') return;
        if (
          url.origin !== 'https://cgate.zhaopin.com' ||
          url.pathname !== '/positionbusiness/searchRecommendCampus/searchRecommendCampusPcSubject'
        )
          return;
        try {
          if (!request.postData || Buffer.byteLength(request.postData, 'utf8') > 32_768)
            throw new Error('invalid body');
          const body: unknown = JSON.parse(request.postData);
          if (!z.object({ pageIndex: z.literal(1) }).safeParse(body).success) return;
          const session = new ZhilianCampusHttpSession({
            network: this.pacer,
            template: {
              url: request.url,
              headers: request.headers,
              body: request.postData,
            },
          });
          observation.onEvent = undefined;
          resolve(session);
        } catch {
          observation.rejectObservation?.();
        }
      };
    });
    // 3.a、立即安装失败处理，避免 Network.enable 失败时留下未处理拒绝。
    void observed.catch(() => undefined);
    await call('Network.enable', { maxPostDataSize: 32_768 }, attached.sessionId);
    await openOwnedPage();
    observation.session = await observed;
    observation.rejectObservation = undefined;
    observation.onEvent = undefined;
    await call('Network.disable', {}, attached.sessionId);
    return observation.session;
  }
}
