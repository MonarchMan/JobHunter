import type { Page } from 'playwright';
import type {
  SourcePageCollection,
  SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';

/** 宿主给采集器的页面预算。浏览器进程及启动配置由宿主保管。 */
export interface BrowserCollectionOptions {
  readonly navigationTimeoutMs?: number;
  readonly maximumPages?: number;
  readonly pageSampling?: 'sequential' | 'first-last';
}

/** 仅在宿主留用同一页面时传递；时间戳同时标记官网已初始化。 */
export interface BrowserPageSession {
  lastRequestAt?: number;
}

/** 只在主动请求期间持有宿主许可；网页客户端的独立超时从获准调用后起算。 */
export function runBrowserRequest<T>(
  request: Pick<SourcePageCollectionRequest, 'runRequest' | 'timeoutMs'>,
  signal: AbortSignal,
  operation: () => Promise<T>,
  closeOnTimeout?: () => void,
): Promise<T> {
  const send = async (): Promise<T> => {
    signal.throwIfAborted();
    if (!closeOnTimeout) return operation();
    const timer = setTimeout(closeOnTimeout, request.timeoutMs);
    try {
      return await operation();
    } finally {
      clearTimeout(timer);
    }
  };
  // 单独调用驱动的协议测试和一次性探测没有 Worker 调度器。
  return request.runRequest ? request.runRequest(signal, send) : send();
}

/** 采集器只借用隔离页面，不持有进程或跨调用保存会话。 */
export type BrowserCollector = (
  page: Page,
  request: SourcePageCollectionRequest,
  options: BrowserCollectionOptions,
  session?: BrowserPageSession,
) => Promise<SourcePageCollection>;
