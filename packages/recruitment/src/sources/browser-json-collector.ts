import { logDiagnostic } from '@jobhunter/common/logging';
import type { Page } from 'playwright';
import { runBrowserRequest, type BrowserCollectionOptions } from './shared/browser/collector.js';
import {
  buildBrowserPageRequest,
  browserListMethod,
  collectBrowserList,
  readListResponse,
  type BrowserListPage,
  type BrowserListResponse,
  type BrowserRequestTemplate,
} from './catalog/browser-json.js';
import {
  SourceError,
  classifyStatus,
  validateOfficialUrl,
  withAbort,
  type SourcePageCollectionRequest,
  type SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';
import { setTimeout as delay } from 'node:timers/promises';

const browserDebugEnabled = process.env.JOBHUNTER_BROWSER_DEBUG === '1';

/** 只记录事件、路径和响应状态，避免输出查询参数和请求体。 */
function browserDebug(...values: unknown[]): void {
  if (browserDebugEnabled) logDiagnostic('debug', 'browser.source', { details: values });
}

const transientListRetryTimeoutMs = 15_000;
const transientListRetryAttempts = 3;

/** 仅接受官网提交的对象型 JSON，禁止将未知负载拼入后续重放。 */
function postData(response: Awaited<ReturnType<Page['waitForResponse']>>): Record<string, unknown> {
  try {
    const value: unknown = response.request().postDataJSON();
    if (typeof value === 'object' && value !== null && !Array.isArray(value))
      return value as Record<string, unknown>;
  } catch {
    // Normalize all provider-specific request parsing failures below.
  }
  throw new SourceError('parse_changed', 'Browser list request body was not valid JSON.');
}

/** 首次捕获的列表数据与当前页面内的重放模板。 */
interface BrowserCapturedPage {
  readonly page: BrowserListPage;
  readonly template: BrowserRequestTemplate;
}

/** 移除浏览器自行管理的请求头，会话凭据由当前页面提供。 */
function requestHeaders(
  response: Awaited<ReturnType<Page['waitForResponse']>>,
): Readonly<Record<string, string>> {
  const forbidden =
    /^(accept-encoding|connection|content-length|cookie|host|origin|referer|sec-.*|user-agent)$/i;
  return Object.fromEntries(
    Object.entries(response.request().headers()).filter(([name]) => !forbidden.test(name)),
  );
}

/** 从首次成功响应提取当前页面专用的请求模板。 */
function requestTemplate(
  response: Awaited<ReturnType<Page['waitForResponse']>>,
): BrowserRequestTemplate {
  return {
    url: response.url(),
    headers: requestHeaders(response),
    body: response.request().method() === 'GET' ? {} : postData(response),
  };
}

/** 解析列表 JSON，保留解析失败的底层异常。 */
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

/** 仅接受来源授权的主机。目录另行登记的新入口只能为自己的落地页提供同源接口。 */
function checkBrowserUrl(
  value: string,
  request: SourcePageCollectionRequest,
  pageUrl?: string,
): URL {
  const url = new URL(value);
  const catalogSite =
    url.origin === request.catalogOrigin &&
    (pageUrl === undefined || url.origin === new URL(pageUrl).origin);
  if (!catalogSite && !request.allowedHosts.includes(url.hostname)) {
    const target = pageUrl === undefined ? '官网跳转' : '职位列表接口';
    throw new SourceError('parse_changed', `${target}使用了未授权的域名：${url.hostname}。`);
  }
  return validateOfficialUrl(value, catalogSite ? [url.hostname] : request.allowedHosts);
}

/** 等待官网首次列表请求，区分接口域名变化和真正的响应超时。 */
async function waitForListResponse(
  page: Page,
  request: SourcePageCollectionRequest,
  expectedPage: number,
  expectedOffset: number,
  timeoutMs: number,
): Promise<BrowserCapturedPage> {
  browserDebug('waiting response', request.listEndpointPath, expectedPage, expectedOffset);
  let response = await page
    .waitForResponse(
      (candidate) =>
        new URL(candidate.url()).pathname === request.listEndpointPath &&
        candidate.request().method() === browserListMethod(request.responseShape) &&
        (candidate.status() === 200 || candidate.status() >= 400),
      { timeout: timeoutMs },
    )
    .catch((error: unknown) => {
      if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error;
      // 前端路由可能在文档就绪后再次跳转。
      if (page.url() !== 'about:blank') checkBrowserUrl(page.url(), request);
      throw new SourceError('temporary', '等待官网职位列表响应超时。', { cause: error });
    });
  // 飞书 ATS 偶发连续空 405 后由官网自身重放同一请求；只给至多三次重试一个短窗口，
  // 不匹配不同筛选请求，也不把其他 4xx 或持续失败吞掉。
  if (response.status() === 405) {
    const retryDeadline = Date.now() + Math.min(transientListRetryTimeoutMs, timeoutMs);
    for (
      let attempt = 0;
      response.status() === 405 && attempt < transientListRetryAttempts;
      attempt += 1
    ) {
      const failedResponse = response;
      browserDebug('transient 405, waiting for identical retry', request.listEndpointPath);
      response = await page
        .waitForResponse(
          (candidate) =>
            candidate.url() === failedResponse.url() &&
            candidate.request().method() === failedResponse.request().method() &&
            candidate.request().postData() === failedResponse.request().postData() &&
            (candidate.status() === 200 || candidate.status() >= 400),
          { timeout: Math.max(1, retryDeadline - Date.now()) },
        )
        .catch((error: unknown) => {
          if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error;
          classifyStatus(405, new Headers(failedResponse.headers()));
          throw error;
        });
      browserDebug('identical retry response', response.status(), request.listEndpointPath);
    }
  }
  checkBrowserUrl(response.url(), request, page.url());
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

/** 在原页面内重放下一页并验证来源、状态和容量。 */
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
  return runBrowserRequest(request, request.signal, () =>
    sendJsonPage(page, request, template, targetPage, expectedOffset),
  );
}

/** 获准发送后重新核对会话与目标页，单次超时不计入排队等待。 */
async function sendJsonPage(
  page: Page,
  request: SourcePageCollectionRequest,
  template: BrowserRequestTemplate,
  targetPage: number,
  expectedOffset: number,
): Promise<BrowserListPage> {
  // 2、在当前匿名会话中更新页码和容量，不导出会话凭据。
  checkBrowserUrl(page.url(), request);
  checkBrowserUrl(template.url, request, page.url());
  const target = buildBrowserPageRequest(
    template,
    request.responseShape,
    targetPage,
    expectedOffset,
    request.pageSize,
    request.categoryIds,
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
  checkBrowserUrl(response.url, request, page.url());
  classifyStatus(
    response.status,
    new Headers(response.retryAfter ? { 'retry-after': response.retryAfter } : {}),
  );
  if (response.oversized)
    throw new SourceError('parse_changed', 'Browser list exceeds size limit.');
  return readListResponse(
    {
      // 同域跳转也可能重置页码，按最终响应地址校验 URL 中的实际分页。
      url: response.url,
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
  options: BrowserCollectionOptions,
): Promise<SourcePageCollection> {
  // 1、先监听列表再导航，校验最终页面，日志只保留主机名，不记录查询参数。
  if (browserDebugEnabled) {
    page.on('request', (candidate) => {
      if (candidate.url().includes(request.listEndpointPath))
        browserDebug('request', candidate.method(), request.listEndpointPath);
    });
    page.on('response', (candidate) => {
      if (candidate.url().includes(request.listEndpointPath))
        browserDebug('response', candidate.status(), request.listEndpointPath);
    });
  }
  const [firstCapture] = await runBrowserRequest(request, request.signal, () =>
    Promise.all([
      waitForListResponse(page, request, 1, 0, request.timeoutMs),
      page
        .goto(request.url, {
          waitUntil: 'domcontentloaded',
          timeout: options.navigationTimeoutMs ?? request.timeoutMs,
        })
        .then(() => {
          const fromHost = new URL(request.url).hostname;
          const toHost = checkBrowserUrl(page.url(), request).hostname;
          if (fromHost !== toHost)
            logDiagnostic('info', 'browser.source.redirect', {
              sourceKey: request.sourceKey,
              fromHost,
              toHost,
            });
        }),
    ]),
  );
  // 2、异步跳转发生在文档加载和首个列表响应之间时同样需要验证。
  checkBrowserUrl(page.url(), request);
  return collectBrowserList(
    {
      ...request,
      maximumPages: Math.min(request.maximumPages, options.maximumPages ?? 1000),
      pageSampling: request.pageSampling ?? options.pageSampling ?? 'sequential',
    },
    firstCapture.page,
    (number, offset, recruitmentId) => {
      const template = firstCapture.template;
      if (!request.feishuRecruitment)
        return requestJsonPage(page, request, template, number, offset);
      // 只改官网已提供的招聘性质选项，不修改当前会话、岗位方向或地点。
      const initial = template.body.recruitment_id_list;
      if (!Array.isArray(initial) || initial.length)
        throw new SourceError('parse_changed', '飞书列表未提供未筛选的招聘性质参数。');
      const body = { ...template.body, recruitment_id_list: recruitmentId ? [recruitmentId] : [] };
      return requestJsonPage(page, request, { ...template, body }, number, offset);
    },
    () => page.url(),
  );
}
