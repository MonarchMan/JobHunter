import {
  SourceError,
  type SourceJsonResponseShape,
  type SourcePageCollection,
  type SourcePageCollectionRequest,
  type SourcePageCollectionResponseShape,
} from '@jobhunter/recruitment/source-contracts';
import { alibabaBrowserJson } from '../companies/alibaba/browser-json.js';
import { antBrowserJson } from '../companies/antgroup/browser-json.js';
import { bilibiliBrowserJson } from '../companies/bilibili/browser-json.js';
import { huaweiBrowserJson } from '../companies/huawei/browser-json.js';
import { meituanBrowserJson } from '../companies/meituan/browser-json.js';
import { neteaseBrowserJson } from '../companies/netease/browser-json.js';
import { qihoo360BrowserJson } from '../companies/qihoo360/browser-json.js';
import { xiaomiBrowserJson } from '../companies/xiaomi/browser-json.js';
import { atsBrowserJson, collectFeishuPartition } from '../shared/feishu/browser-json.js';
import {
  collectJsonListPages,
  parseBrowserListPage,
  type BrowserJsonProtocol,
  type BrowserListPage,
  type BrowserListResponse,
  type BrowserPageRequest,
  type BrowserRequestTemplate,
} from '../shared/browser/json-protocol.js';

export type { BrowserListPage, BrowserListResponse, BrowserPageRequest, BrowserRequestTemplate };

/** 只在运行时入口注册协议，纯企业清单和来源契约均无需加载解析器。 */
const protocols = {
  'ats-job-posts': atsBrowserJson,
  'alibaba-campus': alibabaBrowserJson,
  'antgroup-jobs': antBrowserJson,
  'huawei-campus': huaweiBrowserJson,
  'meituan-jobs': meituanBrowserJson,
  'qihoo360-jobs': qihoo360BrowserJson,
  'xiaomi-jobs': xiaomiBrowserJson,
  'bilibili-social': bilibiliBrowserJson('social'),
  'bilibili-campus': bilibiliBrowserJson('campus'),
  'bilibili-intern': bilibiliBrowserJson('intern'),
  'netease-jobs': neteaseBrowserJson,
} satisfies Record<SourceJsonResponseShape, BrowserJsonProtocol>;

/** 仅接受静态注册的 JSON 协议键，排除原型链属性及专用浏览器驱动。 */
export function isBrowserJsonShape(shape: unknown): shape is SourceJsonResponseShape {
  return typeof shape === 'string' && Object.hasOwn(protocols, shape);
}

/** 调用方绕过类型约束时仍须在构造或解读请求之前拒绝非法键。 */
function resolveProtocol(shape: SourcePageCollectionResponseShape): BrowserJsonProtocol {
  if (!isBrowserJsonShape(shape)) {
    throw new SourceError('parse_changed', 'Unsupported browser JSON protocol.');
  }
  return protocols[shape];
}

/** 首页捕获和分页重放始终使用同一请求方法。 */
export function browserListMethod(shape: SourcePageCollectionResponseShape): 'GET' | 'POST' {
  return resolveProtocol(shape).method;
}

/** 只将本次请求的参数副本交给企业协议，保留首页模板供后续请求使用。 */
export function buildBrowserPageRequest(
  template: BrowserRequestTemplate,
  responseShape: SourcePageCollectionResponseShape,
  pageNumber: number,
  offset: number,
  pageSize?: number,
  categoryIds?: readonly string[],
): BrowserPageRequest {
  const protocol = resolveProtocol(responseShape);
  const url = new URL(template.url);
  const body = { ...template.body };
  protocol.replay({ query: url.searchParams, body, pageNumber, offset, pageSize, categoryIds });
  return { url: url.toString(), method: protocol.method, body };
}

/** 官网默认筛选与渠道不一致或容量、职类被覆盖时必须重读首页。 */
export function shouldReplayFirstPage(
  request: SourcePageCollectionRequest,
  capturedPageSize: number,
): boolean {
  return (
    resolveProtocol(request.responseShape).replayFirstPage === true ||
    Boolean(request.categoryIds?.length) ||
    (request.pageSize !== undefined && request.pageSize !== capturedPageSize)
  );
}

/** 首次捕获与翻页使用同一协议校验。 */
export function readListResponse(
  response: BrowserListResponse,
  request: SourcePageCollectionRequest,
  expectedPage: number,
  expectedOffset: number,
): BrowserListPage {
  const protocol = resolveProtocol(request.responseShape);
  return parseBrowserListPage(protocol, response, request, expectedPage, expectedOffset);
}

/** 根据首屏证据决定是否按指定渠道重读，公共层按同一协议生成分页证据。 */
export async function collectBrowserList(
  request: SourcePageCollectionRequest,
  captured: BrowserListPage,
  read: (page: number, offset: number, recruitmentId?: string) => Promise<BrowserListPage>,
  currentUrl: () => string,
): Promise<SourcePageCollection> {
  const protocol = resolveProtocol(request.responseShape);
  if (request.feishuRecruitment) return collectFeishuPartition(request, read, currentUrl);
  const first = shouldReplayFirstPage(request, captured.limit) ? await read(1, 0) : captured;
  return collectJsonListPages(protocol, request, first, read, currentUrl);
}
