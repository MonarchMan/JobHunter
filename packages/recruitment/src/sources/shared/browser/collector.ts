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

/** 采集器只借用隔离页面，不持有进程或跨调用保存会话。 */
export type BrowserCollector = (
  page: Page,
  request: SourcePageCollectionRequest,
  options: BrowserCollectionOptions,
  session?: BrowserPageSession,
) => Promise<SourcePageCollection>;
