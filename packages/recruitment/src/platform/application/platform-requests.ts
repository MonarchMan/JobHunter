import { AsyncLocalStorage } from 'node:async_hooks';

/** 任务主动发起的业务请求。只为取得请求模板而打开的页面单独计为辅助导航。 */
export type PlatformRequestKind = 'list' | 'detail' | 'navigation';

/** 事件只携带类型，不让 URL、搜索内容或请求头离开连接器。 */
type RequestListener = (kind: PlatformRequestKind) => void;
const requests = new AsyncLocalStorage<{ listener?: RequestListener }>();

/** 每次任务独立计数。会话可能跨任务复用，任务结束时必须解绑迟到回调。 */
export function observePlatformRequests<T>(
  listener: RequestListener,
  work: () => Promise<T>,
): Promise<T> {
  const state: { listener?: RequestListener } = { listener };
  return requests.run(state, async () => {
    try {
      return await work();
    } finally {
      delete state.listener;
    }
  });
}

/** 在等到发送许可并完成本地检查后调用一次。被动响应与仅读取页面状态不计数。 */
export function recordPlatformRequest(kind: PlatformRequestKind): void {
  requests.getStore()?.listener?.(kind);
}
