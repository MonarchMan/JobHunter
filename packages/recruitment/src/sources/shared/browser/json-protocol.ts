import {
  SourceError,
  type SourcePageCollection,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';

/** 只在协议边界读取 JSON 对象。 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 经公司协议校验的列表页，保留原始页长以识别终页。 */
export interface BrowserListPage {
  readonly items: unknown[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number | null;
  /** 官网终页不再提供总数时，沿用首屏总数作为参考。 */
  readonly terminalWithoutTotal?: boolean;
}

/** 官网首页的请求模板，不包含浏览器对象。 */
export interface BrowserRequestTemplate {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Record<string, unknown>;
}

/** 使用首屏模板构造的重放请求。 */
export interface BrowserPageRequest {
  readonly url: string;
  readonly method: 'GET' | 'POST';
  readonly body: Record<string, unknown>;
}

/** 捕获或重放请求得到的原始列表响应。 */
export interface BrowserListResponse {
  readonly url: string;
  readonly status: number;
  readonly requestBody: Record<string, unknown>;
  readonly body: unknown;
}

/** 官网可能按页码或偏移分页，两者都存在时必须同时校验。 */
interface Pagination {
  readonly currentPage: number;
  readonly limit: number;
  readonly offset?: number;
}

/** 协议只更新当前页的模板副本，不持有浏览器会话或发起网络请求。 */
export interface BrowserJsonProtocol {
  readonly method: BrowserPageRequest['method'];
  readonly replayFirstPage?: boolean;
  readonly replay: (page: {
    readonly query: URLSearchParams;
    readonly body: Record<string, unknown>;
    readonly pageNumber: number;
    readonly offset: number;
    readonly pageSize: number | undefined;
    readonly categoryIds: readonly string[] | undefined;
  }) => void;
  readonly pagination: (
    body: Record<string, unknown>,
    query: URLSearchParams,
    request: SourcePageCollectionRequest,
  ) => Pagination;
  readonly parse: (
    body: unknown,
    pagination: Pagination,
    expectedOffset: number,
  ) => { items: unknown; total: unknown; terminalWithoutTotal?: boolean };
  /** 只有在 parse 已严格校验业务状态时才可声明 validated。 */
  readonly success?: 'validated' | { code?: string; status?: number };
  readonly id?: (raw: Record<string, unknown>) => unknown;
  readonly detailUrl?: (requestUrl: string, id: string) => string;
}

/** HTTP 200 仍可能是业务失败。空集合必须有明确成功信号。 */
function checkListStatus(
  success: BrowserJsonProtocol['success'],
  body: unknown,
  empty: boolean,
): void {
  if (success === 'validated') return;
  if (!isRecord(body)) throw new SourceError('parse_changed', 'Missing official list response.');
  const signals: boolean[] = [];
  if ('success' in body) signals.push(body.success === true);
  if ('code' in body) {
    const code = String(body.code);
    signals.push(
      success?.code === undefined ? ['0', '200', '000000'].includes(code) : code === success.code,
    );
  }
  if ('status' in body) {
    signals.push(
      success?.status === undefined
        ? ['0', '200', 'ok', 'success'].includes(String(body.status).toLowerCase())
        : body.status === success.status,
    );
  }
  if (signals.includes(false) || (empty && !signals.length))
    throw new SourceError('parse_changed', 'Official list response did not confirm success.');
}

/** 官网总数允许十进制字符串，不能把 null、布尔值或空白强制转换为零。 */
export function listTotal(value: unknown): number {
  if (typeof value === 'number') return value;
  return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
}

/** 首次捕获与翻页使用同一协议校验。 */
export function parseBrowserListPage(
  protocol: BrowserJsonProtocol,
  response: BrowserListResponse,
  request: SourcePageCollectionRequest,
  expectedPage: number,
  expectedOffset: number,
): BrowserListPage {
  // 1、核对官网请求筛选及实际分页，未命中预期页时不接收正文。
  const query = new URL(response.url).searchParams;
  const pagination = protocol.pagination(response.requestBody, query, request);
  const { limit, currentPage, offset = null } = pagination;
  if (
    !Number.isSafeInteger(limit) ||
    limit <= 0 ||
    !Number.isSafeInteger(currentPage) ||
    currentPage < 1
  ) {
    throw new SourceError(
      'parse_changed',
      'Browser list response has invalid pagination parameters.',
    );
  }
  if (currentPage !== expectedPage || (offset !== null && offset !== expectedOffset)) {
    throw new SourceError(
      'parse_changed',
      'Browser list response pagination did not match the requested page.',
    );
  }
  // 2、公司模块解释信封，公共层核对集合、参考总数和业务成功证据。
  const parsed = protocol.parse(response.body, pagination, expectedOffset);
  const { items } = parsed;
  const total = listTotal(parsed.total);
  if (!Array.isArray(items) || !Number.isSafeInteger(total) || total < 0) {
    throw new SourceError(
      'parse_changed',
      'Browser list response no longer matches the verified schema.',
    );
  }
  checkListStatus(protocol.success, response.body, items.length === 0);
  return {
    items,
    total,
    limit,
    offset,
    ...(parsed.terminalWithoutTotal ? { terminalWithoutTotal: true } : {}),
  };
}

/** 使用指定协议读取已捕获或重放的首页，然后逐页形成去重和覆盖证据。 */
export async function collectJsonListPages(
  protocol: BrowserJsonProtocol,
  request: SourcePageCollectionRequest,
  first: BrowserListPage,
  read: (page: number, offset: number) => Promise<BrowserListPage>,
  currentUrl: () => string,
): Promise<SourcePageCollection> {
  let fetchedPages = 0;
  // 1、按实际分页读取；重复 ID 只记录诊断，不重放已读页面。
  const pages = [];
  const maximumPages = request.maximumPages;
  let coverage: SourcePageCollection['coverage'] = 'complete';
  let totalChanged = false;
  let paginationChanged = false;
  let unidentified = false;
  let duplicateIds = 0;
  // 对每个 ID 只记首见页，重复诊断最多保存五个 ID 及其前十个页码。
  const firstPages = new Map<string, number>();
  const duplicates = new Map<string, Set<number>>();
  const expectedPages = first.total === 0 ? 0 : Math.ceil(first.total / first.limit);
  const sampled = request.pageSampling === 'first-last' && expectedPages > maximumPages;
  const samplePages = sampled
    ? maximumPages <= 1
      ? [1]
      : maximumPages === 2
        ? [1, expectedPages]
        : [1, Math.ceil(expectedPages / 2), expectedPages]
    : [];
  let terminal = false;
  let stalled = false;
  let previousFullPage: string | undefined;
  for (let index = 0; index < (sampled ? samplePages.length : maximumPages); index += 1) {
    const pageNumber = samplePages[index] ?? index + 1;
    if (request.signal.aborted)
      throw new SourceError('temporary', 'Browser collection was aborted.');
    const expectedOffset = (pageNumber - 1) * first.limit;
    const current = pageNumber === 1 ? first : await read(pageNumber, expectedOffset);
    const pageIds: string[] = [];
    if (!current.terminalWithoutTotal && current.total !== first.total) totalChanged = true;
    if (current.limit !== first.limit || current.items.length > current.limit) {
      coverage = 'partial';
      paginationChanged = true;
    }
    // 2、保留原始页长判断分页边界，缺失身份的行只限制覆盖，不截断同页其他职位。
    const records: Record<string, unknown>[] = [];
    for (const value of current.items) {
      const raw = isRecord(value) ? value : {};
      // 专有身份缺失时不能退回通用 ID，否则会合并不同发布记录。
      const rawId = protocol.id
        ? protocol.id(raw)
        : (raw.id ??
          raw.jobId ??
          raw.jobPostId ??
          raw.positionId ??
          raw.publishId ??
          raw.jobUnionId);
      const id =
        typeof rawId === 'string' || Number.isSafeInteger(rawId) ? String(rawId).trim() : '';
      if (!id) {
        unidentified = true;
        coverage = 'partial';
        continue;
      }
      const firstPage = firstPages.get(id);
      if (firstPage === undefined) firstPages.set(id, pageNumber);
      else {
        duplicateIds++;
        if (duplicates.has(id) || duplicates.size < 5) {
          const sample = duplicates.get(id) ?? new Set([firstPage]);
          if (sample.size < 10) sample.add(pageNumber);
          duplicates.set(id, sample);
        }
      }
      pageIds.push(id);
      const explicitUrl = [raw.detailUrl, raw.sourceUrl, raw.url, raw.positionUrl].find(
        (value): value is string => typeof value === 'string' && value.startsWith('https://'),
      );
      const detailUrl = explicitUrl ?? protocol.detailUrl?.(request.url, id);
      records.push({
        ...raw,
        id,
        ...(detailUrl ? { detailUrl } : {}),
      });
    }
    const output = {
      page: pageNumber,
      url: currentUrl(),
      records,
      total: current.terminalWithoutTotal ? first.total : current.total,
      capturedAt: Date.now(),
    };
    fetchedPages++;
    if (request.onPage) await request.onPage(output);
    else pages.push(output);
    if (!sampled && current.items.length < current.limit) {
      terminal = true;
      break;
    }
    if (!sampled) {
      // 3、连续返回同一满页才判定分页未推进；与早先页面重叠不等于卡页。
      const fullPage = JSON.stringify(pageIds.sort());
      if (fullPage === previousFullPage) {
        stalled = true;
        coverage = 'partial';
        break;
      }
      previousFullPage = fullPage;
    }
  }
  if (sampled || !terminal) coverage = 'partial';
  const truncated = !sampled && !terminal;

  return {
    pages,
    coverage,
    diagnostics: {
      reason: stalled
        ? 'pagination_not_advanced'
        : truncated
          ? 'maximum_pages_reached'
          : sampled
            ? 'sampled_pages'
            : paginationChanged
              ? 'invalid_page_boundary'
              : unidentified
                ? 'missing_job_identity'
                : null,
      retryable: false,
      absenceReliable:
        coverage === 'complete' &&
        duplicateIds === 0 &&
        !totalChanged &&
        firstPages.size === first.total,
      expectedCount: first.total,
      discoveredCount: firstPages.size,
      expectedPages,
      fetchedPages,
      duplicateIds,
      totalChanged,
      ...(duplicates.size
        ? {
            duplicateJobSamples: [...duplicates].map(([id, numbers]) => ({
              id,
              pages: [...numbers],
            })),
          }
        : {}),
    },
  };
}
