import { logDiagnostic } from '@jobhunter/common/logging';
import { resolveBrowserExecutablePath } from '@jobhunter/common/browser/executable';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import {
  BrowserPool,
  type BrowserSession,
  type BrowserSessionFactory,
  createPooledSourcePageClient,
  bilibiliCampusProtocol,
  parseBilibiliSocialPage,
  parseBilibiliSocialRequest,
} from '@jobhunter/recruitment';
import {
  SourceError,
  classifyStatus,
  validateOfficialUrl,
  withAbort,
  type SourcePageClient,
  type SourcePageCollectionRequest,
  type SourcePageCollection,
  type SourcePageCollectionResponseShape,
} from '@jobhunter/recruitment/source-contracts';
import { setTimeout as delay } from 'node:timers/promises';
import { collectKuaishouPages } from './kuaishou-browser.js';
import { collectDidiMoka } from './didi-browser.js';
import { collectDjiPages } from './dji-browser.js';
import { collectMokaJobs } from './moka-browser.js';
import { collectJcetSap } from './jcet-browser.js';
import { readMokaPublicPage } from './moka-public-page.js';
import { collectCxtcCampus } from './cxtc-browser.js';
import { collectXymCampus } from './xym-campus-page.js';
import { collectWanxiangJobs } from './wanxiang-browser.js';

/** Worker 运行时数据结构或执行契约。 */
export interface BrowserSourceOptions {
  readonly headless?: boolean;
  readonly executablePath?: string;
  readonly navigationTimeoutMs?: number;
  readonly maximumPages?: number;
  readonly pageSampling?: 'sequential' | 'first-last';
}

/** Worker 运行时数据结构或执行契约。 */
const browserDebugEnabled = process.env.JOBHUNTER_BROWSER_DEBUG === '1';

/** Worker 运行时数据结构或执行契约。 */
function browserDebug(...values: unknown[]): void {
  if (browserDebugEnabled) logDiagnostic('debug', 'browser.source', { details: values });
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
async function launchBrowser(options: BrowserSourceOptions): Promise<Browser> {
  const executablePath = resolveBrowserExecutablePath(options);
  return chromium.launch({
    headless: options.headless ?? true,
    ...(executablePath ? { executablePath } : {}),
  });
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function detailUrlFor(requestUrl: string, id: string): string {
  const url = new URL(requestUrl);
  const basePath = url.pathname.replace(/\/list\/?$/, '').replace(/\/$/, '');
  url.pathname = `${basePath}/${id}/detail`;
  url.search = '';
  url.hash = '';
  return url.toString();
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function postData(response: Awaited<ReturnType<Page['waitForResponse']>>): Record<string, unknown> {
  try {
    const value: unknown = response.request().postDataJSON();
    if (isRecord(value)) return value;
  } catch {
    // Normalize all provider-specific request parsing failures below.
  }
  throw new SourceError('parse_changed', 'Browser list request body was not valid JSON.');
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
interface BrowserListPage {
  readonly items: unknown[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number | null;
}

/** Worker 运行时数据结构或执行契约。 */
export interface BrowserRequestTemplate {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Record<string, unknown>;
}

/** Worker 运行时数据结构或执行契约。 */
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
      if (pageSize !== undefined) body.pageSize = pageSize;
      break;
    case 'meituan-jobs':
      body.page = {
        ...(isRecord(body.page) ? body.page : {}),
        pageNo: pageNumber,
        ...(pageSize === undefined ? {} : { pageSize }),
      };
      body.jobType = [{ code: '2', subCode: [] }];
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
    (request.pageSize !== undefined && request.pageSize !== capturedPageSize)
  );
}

/** Worker 运行时数据结构或执行契约。 */
interface BrowserListResponse {
  readonly url: string;
  readonly status: number;
  readonly requestBody: Record<string, unknown>;
  readonly body: unknown;
}

/** Worker 运行时数据结构或执行契约。 */
interface BrowserCapturedPage {
  readonly page: BrowserListPage;
  readonly template: BrowserRequestTemplate;
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function requestHeaders(
  response: Awaited<ReturnType<Page['waitForResponse']>>,
): Readonly<Record<string, string>> {
  const forbidden =
    /^(accept-encoding|connection|content-length|cookie|host|origin|referer|sec-.*|user-agent)$/i;
  return Object.fromEntries(
    Object.entries(response.request().headers()).filter(([name]) => !forbidden.test(name)),
  );
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function requestTemplate(
  response: Awaited<ReturnType<Page['waitForResponse']>>,
): BrowserRequestTemplate {
  return {
    url: response.url(),
    headers: requestHeaders(response),
    body: response.request().method() === 'GET' ? {} : postData(response),
  };
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
async function browserListResponse(
  response: Awaited<ReturnType<Page['waitForResponse']>>,
): Promise<BrowserListResponse> {
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    throw new SourceError('parse_changed', 'Browser list response was not valid JSON.', {
      cause: error,
    });
  }
  return {
    url: response.url(),
    status: response.status(),
    requestBody: response.request().method() === 'GET' ? {} : postData(response),
    body,
  };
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
function readListResponse(
  response: BrowserListResponse,
  request: SourcePageCollectionRequest,
  expectedPage: number,
  expectedOffset: number,
): BrowserListPage {
  // Job records are read from the official JSON response, never from rendered
  // job-card text. The browser is only the signed session that receives it.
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
    case 'alibaba-campus':
      limit = Number(requestBody.pageSize);
      currentPage = Number(requestBody.pageIndex);
      break;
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
    case 'meituan-jobs':
      if (!isRecord(body) || !isRecord(body.data) || !isRecord(body.data.page)) {
        throw new SourceError('parse_changed', 'Meituan list response has no data/page object.');
      }
      items = body.data.list;
      total = listTotal(body.data.page.totalCount);
      break;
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

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
async function waitForListResponse(
  page: Page,
  request: SourcePageCollectionRequest,
  expectedPage: number,
  expectedOffset: number,
  timeoutMs: number,
): Promise<BrowserCapturedPage> {
  browserDebug('waiting response', request.listEndpointPath, expectedPage, expectedOffset);
  const response = await page.waitForResponse(
    (candidate) =>
      new URL(candidate.url()).pathname === request.listEndpointPath &&
      request.allowedHosts.includes(new URL(candidate.url()).hostname) &&
      candidate.request().method() === (request.responseShape === 'xiaomi-jobs' ? 'GET' : 'POST') &&
      (candidate.status() === 200 || candidate.status() >= 400),
    { timeout: timeoutMs },
  );
  browserDebug('matched response', response.status(), request.listEndpointPath);
  if (response.status() >= 400) classifyStatus(response.status(), new Headers(response.headers()));
  if (Number(response.headers()['content-length']) > request.maximumResponseBytes)
    throw new SourceError('parse_changed', 'Browser list exceeds size limit.');
  const template = requestTemplate(response);
  browserDebug('template headers', Object.keys(template.headers));
  const parsed = await browserListResponse(response);
  if (Buffer.byteLength(JSON.stringify(parsed.body)) > request.maximumResponseBytes)
    throw new SourceError('parse_changed', 'Browser list exceeds size limit.');
  return {
    page: readListResponse(parsed, request, expectedPage, expectedOffset),
    template,
  };
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
async function requestJsonPage(
  page: Page,
  request: SourcePageCollectionRequest,
  template: BrowserRequestTemplate,
  targetPage: number,
  expectedOffset: number,
): Promise<BrowserListPage> {
  // 1、按来源指定间隔串行请求；取消信号结束等待，禁止失败后密集重放。
  if (request.minimumRequestIntervalMs) {
    await delay(request.minimumRequestIntervalMs, undefined, { signal: request.signal });
  }
  await request.beforeRequest?.(request.signal);
  // 2、在当前匿名会话中更新页码和容量，不导出会话凭据。
  const target = buildBrowserPageRequest(
    template,
    request.responseShape,
    targetPage,
    expectedOffset,
    request.pageSize,
  );
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(request.timeoutMs)]);
  const response = await withAbort(signal, () =>
    page.evaluate(
      async ({ target: input, headers, timeoutMs, maximumBytes }) => {
        const result = await fetch(input.url, {
          method: input.method,
          headers,
          signal: AbortSignal.timeout(timeoutMs),
          ...(input.method === 'GET' ? {} : { body: JSON.stringify(input.body) }),
        });
        const retryAfter = result.headers.get('retry-after');
        if (!result.ok)
          return {
            url: result.url,
            status: result.status,
            retryAfter,
            body: null,
            oversized: false,
          };
        const bytes = await result.arrayBuffer();
        if (bytes.byteLength > maximumBytes)
          return {
            url: result.url,
            status: result.status,
            retryAfter,
            body: null,
            oversized: true,
          };
        const text = new TextDecoder().decode(bytes);
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(text);
        } catch {
          // The boundary below reports a provider response change.
        }
        return {
          url: result.url,
          status: result.status,
          body: parsed,
          retryAfter,
          oversized: false,
        };
      },
      {
        target,
        headers: template.headers,
        timeoutMs: request.timeoutMs,
        maximumBytes: request.maximumResponseBytes,
      },
    ),
  );
  browserDebug('replayed JSON response', targetPage, response.status);
  classifyStatus(
    response.status,
    new Headers(response.retryAfter ? { 'retry-after': response.retryAfter } : {}),
  );
  validateOfficialUrl(response.url, request.allowedHosts);
  if (response.oversized)
    throw new SourceError('parse_changed', 'Browser list exceeds size limit.');
  return readListResponse(
    {
      url: target.url,
      status: response.status,
      requestBody: target.body,
      body: response.body,
    },
    request,
    targetPage,
    expectedOffset,
  );
}

/** 在匿名会话中按实际页长采集 JSON 分页，分别记录覆盖和未见判断依据。 */
export async function collectJsonPages(
  page: Page,
  request: SourcePageCollectionRequest,
  options: BrowserSourceOptions,
): Promise<SourcePageCollection> {
  const [firstCapture] = await Promise.all([
    waitForListResponse(page, request, 1, 0, request.timeoutMs),
    page.goto(request.url, {
      waitUntil: 'domcontentloaded',
      timeout: options.navigationTimeoutMs ?? request.timeoutMs,
    }),
  ]);
  const firstTemplate = firstCapture.template;
  // The campus landing page initially requests graduate + internship jobs.
  // Reuse the initialized anonymous session but narrow the JSON body to the
  // independently configured internship channel before collecting page 1.
  const first = shouldReplayFirstPage(request, firstCapture.page.limit)
    ? await requestJsonPage(page, request, firstTemplate, 1, 0)
    : firstCapture.page;
  // 1、按实际分页读取；重复 ID 只记录诊断，不重放已读页面。
  const pages = [];
  const maximumPages = Math.min(request.maximumPages, options.maximumPages ?? 1_000);
  let coverage: SourcePageCollection['coverage'] = 'complete';
  let totalChanged = false;
  let paginationChanged = false;
  let unidentified = false;
  let duplicateIds = 0;
  const seenIds = new Set<string>();
  const idPages = new Map<string, number[]>();
  const expectedPages = first.total === 0 ? 0 : Math.ceil(first.total / first.limit);
  const sampled = options.pageSampling === 'first-last' && expectedPages > maximumPages;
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
    const current =
      pageNumber === 1
        ? first
        : await requestJsonPage(page, request, firstTemplate, pageNumber, expectedOffset);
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
      if (seenIds.has(id)) {
        duplicateIds += 1;
      }
      seenIds.add(id);
      pageIds.push(id);
      idPages.set(id, [...(idPages.get(id) ?? []), pageNumber]);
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
    pages.push({
      page: pageNumber,
      url: page.url(),
      records,
      total: current.total,
      capturedAt: Date.now(),
    });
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
  const duplicates = [...idPages].filter(([, numbers]) => numbers.length > 1);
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
        seenIds.size === first.total,
      expectedCount: first.total,
      discoveredCount: seenIds.size,
      expectedPages,
      fetchedPages: pages.length,
      duplicateIds,
      totalChanged,
      ...(duplicates.length
        ? {
            duplicateJobSamples: duplicates
              .slice(0, 5)
              .map(([id, numbers]) => ({ id, pages: [...new Set(numbers)] })),
          }
        : {}),
    },
  };
}

/** 执行 Worker 任务、浏览器访问或进程管理辅助逻辑。 */
function createSessionFactory(
  options: BrowserSourceOptions,
  sharedBrowser?: () => Promise<Browser>,
): BrowserSessionFactory<SourcePageClient> {
  return {
    create(): Promise<BrowserSession<SourcePageClient>> {
      let ownedBrowser: Browser | undefined;
      /** 一次性调用拥有进程，Worker 调用仅借用共享进程。 */
      async function getBrowser(): Promise<Browser> {
        if (sharedBrowser) return sharedBrowser();
        ownedBrowser ??= await launchBrowser(options);
        return ownedBrowser;
      }
      let context: BrowserContext | undefined;
      /** 异步启动可能晚于取消，迟到的上下文也必须归还。 */
      async function openPage(signal: AbortSignal): Promise<Page> {
        const browser = await getBrowser();
        signal.throwIfAborted();
        context ??= await browser.newContext();
        if (signal.aborted) {
          await context.close();
          signal.throwIfAborted();
        }
        return context.newPage();
      }
      const pageClient: SourcePageClient = {
        async snapshot(request) {
          validateOfficialUrl(request.url, request.allowedHosts);
          const page = await openPage(request.signal);
          const response = await page.goto(request.url, {
            waitUntil: 'domcontentloaded',
            timeout: request.timeoutMs,
          });
          if (response) classifyStatus(response.status(), new Headers(response.headers()));
          validateOfficialUrl(page.url(), request.allowedHosts);
          const html = await page.content();
          if (Buffer.byteLength(html) > request.maximumResponseBytes)
            throw new SourceError('parse_changed', 'Browser snapshot exceeds size limit.');
          return { url: page.url(), html, capturedAt: Date.now() };
        },
        async collect(request) {
          validateOfficialUrl(request.url, request.allowedHosts);
          const page = await openPage(request.signal);
          if (request.responseShape === 'dji-moka') return collectDjiPages(page, request, options);
          if (request.responseShape === 'moka-public-jobs') return collectMokaJobs(page, request);
          if (request.responseShape === 'jcet-sap') return collectJcetSap(page, request);
          if (request.responseShape === 'moka-public-page')
            return readMokaPublicPage(page, request);
          if (request.responseShape === 'cxtc-campus') return collectCxtcCampus(page, request);
          if (request.responseShape === '51job-campus-project')
            return collectXymCampus(page, request);
          if (request.responseShape === 'wanxiang-jobs') return collectWanxiangJobs(page, request);
          // 滴滴原始客户端直接返回白名单集合，调试模式也不记录其原始响应或会话参数。
          if (request.responseShape === 'didi-moka' || request.responseShape === 'didi-moka-detail')
            return collectDidiMoka(page, request, options);
          // 快手原始请求可能携带匿名运行时参数，调试模式也不记录其完整请求 URL。
          if (browserDebugEnabled && request.responseShape !== 'kuaishou-jobs') {
            page.on('request', (candidate) => {
              if (candidate.url().includes(request.listEndpointPath))
                browserDebug('request', candidate.method(), request.listEndpointPath);
            });
            page.on('response', (candidate) => {
              if (candidate.url().includes(request.listEndpointPath))
                browserDebug('response', candidate.status(), request.listEndpointPath);
            });
          }
          return request.responseShape === 'kuaishou-jobs'
            ? collectKuaishouPages(page, request, options)
            : collectJsonPages(page, request, options);
        },
      };
      return Promise.resolve({
        page: pageClient,
        async close() {
          try {
            await context?.close();
          } finally {
            await ownedBrowser?.close();
          }
        },
      });
    },
  };
}

/** Worker 拥有浏览器进程；来源请求只拥有隔离上下文。 */
export interface ManagedSourcePageClient extends SourcePageClient {
  close(): Promise<void>;
}

/** 创建按需复用进程的来源客户端；调用方必须在 Worker 退出时关闭。 */
export function createSourcePageClient(
  options: BrowserSourceOptions = {},
): ManagedSourcePageClient {
  let pending: Promise<Browser> | undefined;
  let closed = false;
  let closing: Promise<void> | undefined;
  /** 异步启动前后均重新读取退出状态，不能沿用 await 前的判断。 */
  function assertOpen(): void {
    if (closed) throw new SourceError('temporary', 'Source browser client is closed.');
  }
  /** 1、合并启动；2、断开或启动失败后允许下一请求重建，不重放失败请求。 */
  async function getBrowser(): Promise<Browser> {
    assertOpen();
    if (!pending) {
      const launch = launchBrowser(options);
      pending = launch;
      void launch.then(
        (browser) => {
          browser.on('disconnected', () => {
            if (pending === launch) pending = undefined;
          });
        },
        () => {
          if (pending === launch) pending = undefined;
        },
      );
    }
    const browser = await pending;
    assertOpen();
    if (!browser.isConnected()) {
      pending = undefined;
      throw new SourceError('temporary', 'Source browser disconnected.');
    }
    return browser;
  }
  const client = createPooledSourcePageClient(
    new BrowserPool(createSessionFactory(options, getBrowser)),
  );
  return {
    ...client,
    close(): Promise<void> {
      // 3、先拒绝后续请求，再等待并释放晚到启动；重复退出共享同一清理过程。
      closed = true;
      closing ??= (async () => {
        let browser: Browser | undefined;
        try {
          browser = await pending;
        } catch {
          /* 启动失败时没有需要释放的进程。 */
        }
        await browser?.close();
      })();
      return closing;
    },
  };
}

/** 一次性探测仍按请求关闭进程，不要求既有调用方持有 Worker 生命周期。 */
export function createPlaywrightSourcePageClient(
  options: BrowserSourceOptions = {},
): SourcePageClient {
  return createPooledSourcePageClient(new BrowserPool(createSessionFactory(options)));
}

export { resolveBrowserExecutablePath } from '@jobhunter/common/browser/executable';
