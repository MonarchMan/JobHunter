import {
  SourceError,
  type SourcePageCollection,
  type SourcePageCollectionResponseShape,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { bilibiliCampusProtocol } from '../../companies/bilibili/campus/schemas.js';
import {
  parseBilibiliSocialPage,
  parseBilibiliSocialRequest,
} from '../../companies/bilibili/social/schemas.js';

/** 只在协议边界读取 JSON 对象。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 从 ATS 列表入口和稳定 ID 生成详情地址。 */
function detailUrlFor(requestUrl: string, id: string): string {
  const url = new URL(requestUrl);
  const basePath = url.pathname.replace(/\/list\/?$/, '').replace(/\/$/, '');
  url.pathname = `${basePath}/${id}/detail`;
  url.search = '';
  url.hash = '';
  return url.toString();
}

/** 经公司协议校验的列表页，保留原始页长以识别终页。 */
export interface BrowserListPage {
  readonly items: unknown[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number | null;
}

/** 官网列表请求与响应的传输契约，不包含浏览器对象。 */
export interface BrowserRequestTemplate {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Record<string, unknown>;
}

/** 官网列表请求与响应的传输契约，不包含浏览器对象。 */
export interface BrowserPageRequest {
  readonly url: string;
  readonly method: 'GET' | 'POST';
  readonly body: Record<string, unknown>;
}

/** 根据模板构造指定页的可重放请求。 */
export function buildBrowserPageRequest(
  template: BrowserRequestTemplate,
  responseShape: SourcePageCollectionResponseShape,
  pageNumber: number,
  offset: number,
  pageSize?: number,
  categoryIds?: readonly string[],
): BrowserPageRequest {
  const url = new URL(template.url);
  const body = { ...template.body };
  switch (responseShape) {
    case 'wanxiang-jobs':
    case '51job-campus-project':
      throw new SourceError('parse_changed', 'Campus project requires its official page.');
    case 'cxtc-campus':
      throw new SourceError('parse_changed', 'XTC requires the official campus project client.');
    case 'didi-moka':
    case 'didi-moka-detail':
    case 'dji-moka':
      throw new SourceError('parse_changed', 'Didi requires its official runtime driver.');
    case 'moka-public-jobs':
      throw new SourceError('parse_changed', 'Moka requires its official runtime driver.');
    case 'jcet-sap':
      throw new SourceError('parse_changed', 'JCET requires its official runtime driver.');
    case 'moka-public-page':
      throw new SourceError('parse_changed', 'Moka public pages require the rendered page reader.');
    case 'kuaishou-jobs':
      throw new SourceError('parse_changed', 'Kuaishou requires its official runtime driver.');
    case 'ats-job-posts':
      url.searchParams.set('offset', String(offset));
      body.offset = offset;
      if (pageSize !== undefined) {
        url.searchParams.set('limit', String(pageSize));
        body.limit = pageSize;
      }
      break;
    case 'alibaba-campus':
      body.pageIndex = pageNumber;
      if (categoryIds?.length) body.subCategories = categoryIds.join(',');
      if (pageSize !== undefined) body.pageSize = pageSize;
      break;
    case 'meituan-jobs':
      body.page = {
        ...(isRecord(body.page) ? body.page : {}),
        pageNo: pageNumber,
        ...(pageSize === undefined ? {} : { pageSize }),
      };
      body.jobType = [{ code: '2', subCode: [] }];
      if (categoryIds?.length) body.jfJgList = categoryIds.map((code) => ({ code, subCode: [] }));
      break;
    case 'qihoo360-jobs':
      body.page = pageNumber;
      if (pageSize !== undefined) body.limit = pageSize;
      break;
    case 'xiaomi-jobs':
      url.searchParams.set('pageNum', String(pageNumber));
      if (pageSize !== undefined) url.searchParams.set('pageSize', String(pageSize));
      break;
    case 'netease-jobs':
      body.currentPage = pageNumber;
      if (categoryIds?.length) body.postType = categoryIds.join(',');
      if (pageSize !== undefined) body.pageSize = pageSize;
      break;
    case 'bilibili-campus':
    case 'bilibili-intern':
    case 'bilibili-social':
      // B 站容量必须来自适配器配置，响应 pages/size 在末页不可靠。
      body.pageNum = pageNumber;
      if (pageSize !== undefined) body.pageSize = pageSize;
      break;
    case 'huawei-campus':
      body.curPage = pageNumber;
      if (pageSize !== undefined) body.pageSize = pageSize;
      break;
  }
  return {
    url: url.toString(),
    method: responseShape === 'xiaomi-jobs' ? 'GET' : 'POST',
    body,
  };
}

/** 判断分页游标是否需要重新请求第一页。 */
export function shouldReplayFirstPage(
  request: SourcePageCollectionRequest,
  capturedPageSize: number,
): boolean {
  return (
    request.responseShape === 'meituan-jobs' ||
    Boolean(request.categoryIds?.length) ||
    (request.pageSize !== undefined && request.pageSize !== capturedPageSize)
  );
}

/** 官网列表请求与响应的传输契约，不包含浏览器对象。 */
export interface BrowserListResponse {
  readonly url: string;
  readonly status: number;
  readonly requestBody: Record<string, unknown>;
  readonly body: unknown;
}

/** 捕获首页时由官网协议决定请求方法。 */
export function browserListMethod(shape: SourcePageCollectionResponseShape): 'GET' | 'POST' {
  return shape === 'xiaomi-jobs' ? 'GET' : 'POST';
}

/** HTTP 200 仍可能是业务失败。空集合必须有明确成功信号，不能单凭数组判定全站无职位。 */
function checkListStatus(
  shape: SourcePageCollectionRequest['responseShape'],
  body: unknown,
  empty: boolean,
): void {
  // B 站独立协议已经校验业务状态和渠道。
  if (shape.startsWith('bilibili-')) return;
  if (!isRecord(body)) throw new SourceError('parse_changed', 'Missing official list response.');
  const signals: boolean[] = [];
  if ('success' in body) signals.push(body.success === true);
  if ('code' in body) {
    const code = String(body.code);
    if (shape === 'netease-jobs') signals.push(code === '200');
    else if (shape === 'xiaomi-jobs' || shape === 'ats-job-posts' || shape === 'qihoo360-jobs')
      signals.push(code === '0');
    else signals.push(['0', '200', '000000'].includes(code));
  }
  if ('status' in body) {
    signals.push(
      shape === 'meituan-jobs'
        ? body.status === 1
        : ['0', '200', 'ok', 'success'].includes(String(body.status).toLowerCase()),
    );
  }
  if (signals.includes(false) || (empty && !signals.length))
    throw new SourceError('parse_changed', 'Official list response did not confirm success.');
}

/** 官网总数允许十进制字符串，不能把 null、布尔值或空白强制转换为零。 */
function listTotal(value: unknown): number {
  if (typeof value === 'number') return value;
  return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
}

/** 首次捕获与翻页使用同一协议校验。 */
export function readListResponse(
  response: BrowserListResponse,
  request: SourcePageCollectionRequest,
  expectedPage: number,
  expectedOffset: number,
): BrowserListPage {
  // 来源身份和正文取自官网 JSON，页面仅提供匿名会话。
  const query = new URL(response.url).searchParams;
  const requestBody = response.requestBody;
  const queryLimit = Number(query.get('limit'));
  const queryOffset = Number(query.get('offset'));
  let limit: number;
  let currentPage: number;
  let offset: number | null = null;
  switch (request.responseShape) {
    case 'jcet-sap':
      throw new SourceError('parse_changed', 'JCET requires its official runtime driver.');
    case 'wanxiang-jobs':
    case '51job-campus-project':
      throw new SourceError('parse_changed', 'Campus project requires its official page.');
    case 'cxtc-campus':
      throw new SourceError('parse_changed', 'XTC requires the official campus project client.');
    case 'didi-moka':
    case 'didi-moka-detail':
    case 'dji-moka':
      throw new SourceError('parse_changed', 'Didi requires its official runtime driver.');
    case 'moka-public-jobs':
      throw new SourceError('parse_changed', 'Moka requires its official runtime driver.');
    case 'moka-public-page':
      throw new SourceError('parse_changed', 'Moka public pages require the rendered page reader.');
    case 'kuaishou-jobs':
      throw new SourceError('parse_changed', 'Kuaishou requires its official runtime driver.');
    case 'ats-job-posts':
      limit = queryLimit;
      offset = queryOffset;
      currentPage = Math.floor(offset / limit) + 1;
      break;
    case 'alibaba-campus': {
      // 仅接收入口指定集团的列表，防止官网丢失筛选后将全集团职位视作本来源。
      const circle = new URL(request.url).searchParams.get('circleCodes');
      const circles = requestBody.circleCodes;
      if (circle && (!Array.isArray(circles) || circles.length !== 1 || circles[0] !== circle))
        throw new SourceError('parse_changed', '阿里社招列表的业务集团筛选与入口不符。');
      limit = Number(requestBody.pageSize);
      currentPage = Number(requestBody.pageIndex);
      break;
    }
    case 'meituan-jobs':
      if (!isRecord(requestBody.page)) {
        throw new SourceError('parse_changed', 'Meituan list request has no page object.');
      }
      limit = Number(requestBody.page.pageSize);
      currentPage = Number(requestBody.page.pageNo);
      break;
    case 'qihoo360-jobs':
      limit = Number(requestBody.limit);
      currentPage = Number(requestBody.page);
      break;
    case 'xiaomi-jobs':
      limit = Number(query.get('pageSize'));
      currentPage = Number(query.get('pageNum'));
      break;
    case 'netease-jobs':
      limit = Number(requestBody.pageSize);
      currentPage = Number(requestBody.currentPage);
      break;
    case 'bilibili-campus':
    case 'bilibili-intern':
    case 'bilibili-social': {
      const pagination = (
        request.responseShape === 'bilibili-social'
          ? parseBilibiliSocialRequest
          : bilibiliCampusProtocol(
              request.responseShape === 'bilibili-intern' ? 'intern' : 'campus',
            ).parseRequest
      )(requestBody);
      limit = pagination.pageSize;
      currentPage = pagination.pageNum;
      break;
    }
    case 'huawei-campus':
      limit = Number(requestBody.pageSize);
      currentPage = Number(requestBody.curPage);
      break;
  }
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
  const body = response.body;
  let items: unknown;
  let total: number;
  switch (request.responseShape) {
    case 'ats-job-posts':
      if (!isRecord(body) || !isRecord(body.data)) {
        throw new SourceError('parse_changed', 'Browser list response has no data object.');
      }
      items = body.data.job_post_list;
      total = listTotal(body.data.count);
      break;
    case 'alibaba-campus':
      if (!isRecord(body) || !isRecord(body.content)) {
        throw new SourceError('parse_changed', 'Alibaba list response has no content object.');
      }
      items = body.content.datas;
      total = listTotal(body.content.totalCount);
      break;
    case 'meituan-jobs': {
      if (!isRecord(body) || !isRecord(body.data) || !isRecord(body.data.page)) {
        throw new SourceError('parse_changed', 'Meituan list response has no data/page object.');
      }
      const page = body.data.page;
      items = body.data.list;
      total = listTotal(page.totalCount);
      // 美团末页恰好满页时，下一页成功响应的 list 为 null。页内缺失列表仍按协议异常处理。
      if (
        items === null &&
        body.status === 1 &&
        currentPage > 1 &&
        page.pageNo === currentPage &&
        page.pageSize === limit &&
        page.totalPage === currentPage - 1 &&
        total === expectedOffset
      ) {
        items = [];
      }
      break;
    }
    case 'qihoo360-jobs':
      if (!isRecord(body)) {
        throw new SourceError('parse_changed', '360 list response has no response object.');
      }
      items = body.data;
      total = listTotal(body.count);
      break;
    case 'xiaomi-jobs':
      if (!isRecord(body) || !isRecord(body.data)) {
        throw new SourceError('parse_changed', 'Xiaomi list response has no data object.');
      }
      items = body.data.list;
      total = listTotal(body.data.total);
      break;
    case 'netease-jobs':
      if (!isRecord(body) || !isRecord(body.data)) {
        throw new SourceError('parse_changed', 'NetEase list response has no data object.');
      }
      items = body.data.list;
      total = listTotal(body.data.total);
      break;
    case 'bilibili-campus':
    case 'bilibili-intern':
    case 'bilibili-social': {
      // 公司模块按渠道校验业务 code 与职位性质，Worker 只负责浏览器传输。
      const parsed = (
        request.responseShape === 'bilibili-social'
          ? parseBilibiliSocialPage
          : bilibiliCampusProtocol(
              request.responseShape === 'bilibili-intern' ? 'intern' : 'campus',
            ).parsePage
      )(body);
      items = parsed.records;
      total = parsed.total;
      break;
    }
    case 'huawei-campus':
      if (!isRecord(body) || !isRecord(body.data) || !isRecord(body.data.pageVO)) {
        throw new SourceError('parse_changed', 'Huawei list response has no pageVO object.');
      }
      items = body.data.result;
      total = listTotal(body.data.pageVO.totalRows);
      break;
  }
  if (!Array.isArray(items) || !Number.isSafeInteger(total) || total < 0) {
    throw new SourceError(
      'parse_changed',
      'Browser list response no longer matches the verified schema.',
    );
  }
  checkListStatus(request.responseShape, body, items.length === 0);
  return { items, total, limit, offset };
}

/** 根据首屏证据决定是否按指定渠道重读，并逐页形成去重和覆盖证据。 */
export async function collectBrowserList(
  request: SourcePageCollectionRequest,
  captured: BrowserListPage,
  read: (page: number, offset: number) => Promise<BrowserListPage>,
  currentUrl: () => string,
): Promise<SourcePageCollection> {
  const first = shouldReplayFirstPage(request, captured.limit) ? await read(1, 0) : captured;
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
    if (current.total !== first.total) totalChanged = true;
    if (current.limit !== first.limit || current.items.length > current.limit) {
      coverage = 'partial';
      paginationChanged = true;
    }
    // 保留原始页长判断分页边界，缺失身份的行只限制覆盖，不截断同页其他职位。
    const records: Record<string, unknown>[] = [];
    for (const value of current.items) {
      const raw = isRecord(value) ? value : {};
      // 2、小米发布职位的身份是 jobPostId，同一 jobId 可以对应不同发布记录。
      const rawId =
        request.responseShape === 'xiaomi-jobs'
          ? raw.jobPostId
          : request.responseShape === 'meituan-jobs'
            ? raw.jobUnionId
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
      const detailUrl =
        explicitUrl ??
        (request.responseShape === 'ats-job-posts' ? detailUrlFor(request.url, id) : null);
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
      total: current.total,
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
