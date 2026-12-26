import { setTimeout as delay } from 'node:timers/promises';
import {
  SourceError,
  PageBoundary,
  type SourcePageCollection,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import {
  kuaishouSite,
  parseKuaishouDictionaries,
  parseKuaishouPage,
  selectKuaishouProject,
  validateKuaishouCollection,
  type KuaishouParsedPage,
  type KuaishouKey,
} from './protocol.js';
import { invokeKuaishouRuntime, kuaishouRuntimeReady } from './native.js';
import type { Page } from 'playwright';
import {
  runBrowserRequest,
  type BrowserCollectionOptions,
} from '../../shared/browser/collector.js';

/** 借用宿主隔离页面调用快手官网运行时，原始请求参数不进入日志。 */
export async function collectKuaishouPages(
  page: Page,
  request: SourcePageCollectionRequest,
  options: BrowserCollectionOptions,
): Promise<SourcePageCollection> {
  // 1、限定站点/来源/接口组合，加载不会自动发出职位列表请求的公开首页。
  const site = kuaishouSite(request.sourceKey);
  if (
    request.url !== site.entry ||
    request.listEndpointPath !== site.endpoint ||
    !request.allowedHosts.includes(site.host)
  )
    throw new SourceError('parse_changed', 'Kuaishou browser request identity changed.');
  const key = request.sourceKey as KuaishouKey;
  const size = request.pageSize ?? 50;
  if (!Number.isInteger(size) || size < 1 || size > 100)
    throw new SourceError('parse_changed', 'Kuaishou page capacity is invalid.');
  const signal = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(request.operationTimeoutMs ?? 300_000),
  ]);
  const closeOnAbort = (): void => {
    void page.close().catch(() => undefined);
  };
  signal.addEventListener('abort', closeOnAbort, { once: true });
  let lastCall = 0;
  const interval = Math.max(5_000, request.minimumRequestIntervalMs ?? 0);
  /** 官网业务码 10001 是短暂超时；按原限流间隔重试一次。 */
  const isOfficialTimeout = (value: unknown): boolean =>
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    (value as { readonly code?: unknown }).code === 10001;
  const callRuntime = async (
    input: Parameters<typeof invokeKuaishouRuntime>[0],
  ): Promise<unknown> => {
    await delay(Math.max(0, lastCall + interval - Date.now()), undefined, { signal });
    return runBrowserRequest(
      request,
      signal,
      () => {
        lastCall = Date.now();
        return page.evaluate(invokeKuaishouRuntime, input);
      },
      closeOnAbort,
    );
  };
  /** 单次调用有独立截止时间，结果大小受限；不输出上游请求头、签名或错误正文。 */
  const invoke = async (input: Parameters<typeof invokeKuaishouRuntime>[0]): Promise<unknown> => {
    if (signal.aborted) throw new SourceError('temporary', 'Kuaishou collection was aborted.');
    try {
      let value = await callRuntime(input);
      if (isOfficialTimeout(value)) value = await callRuntime(input);
      if (Buffer.byteLength(JSON.stringify(value)) > request.maximumResponseBytes)
        throw new SourceError('parse_changed', 'Kuaishou response exceeds the configured limit.');
      return value;
    } catch (error) {
      if (error instanceof SourceError) throw error;
      throw new SourceError(
        page.isClosed() ? 'temporary' : 'parse_changed',
        'Kuaishou official runtime call failed.',
      );
    }
  };
  try {
    if (signal.aborted) throw new SourceError('temporary', 'Kuaishou collection was aborted.');
    await runBrowserRequest(request, signal, () =>
      page.goto(site.bootstrap, { waitUntil: 'domcontentloaded', timeout: request.timeoutMs }),
    );
    // 2、仅等待超时或生命周期中断允许重试；脚本错误须显式失败，避免掩盖确定性缺陷。
    await page
      .waitForFunction(kuaishouRuntimeReady, undefined, { timeout: request.timeoutMs })
      .catch(async (error: unknown) => {
        const { errors } = await import('playwright');
        if (error instanceof errors.TimeoutError || signal.aborted || page.isClosed())
          throw new SourceError('temporary', 'Kuaishou official runtime did not become ready.');
        throw new SourceError('parse_changed', 'Kuaishou official runtime readiness check failed.');
      });
    // 3、主站解码字典；校园站动态选择最新对应性质项目，互不借用社会招聘证据。
    const project = site.campus
      ? selectKuaishouProject(await invoke({ campus: true, operation: 'projects' }), site.nature)
      : undefined;
    const dictionaries = site.campus
      ? {}
      : parseKuaishouDictionaries(await invoke({ campus: false, operation: 'dictionaries' }));
    const pages: SourcePageCollection['pages'][number][] = [];
    const read = async (number: number): Promise<KuaishouParsedPage> => {
      const value = await invoke({
        campus: site.campus,
        operation: 'list',
        pageNum: number,
        pageSize: size,
        nature: site.nature,
        ...(request.categoryIds?.length ? { categoryIds: request.categoryIds } : {}),
        ...(project ? { project } : {}),
      });
      const parsed = parseKuaishouPage(value, key, number, size, dictionaries, project);
      if (!parsed.terminal)
        pages.push({
          page: number,
          url: site.entry,
          records: parsed.records,
          total: parsed.total,
          capturedAt: Date.now(),
        });
      return parsed;
    };
    let lastParsed = await read(1);
    const total = lastParsed.total;
    const count = Math.max(1, Math.ceil(total / size));
    const limit = Math.max(
      1,
      Math.min(request.maximumPages, options.maximumPages ?? request.maximumPages),
    );
    const sampled = options.pageSampling === 'first-last' && count > limit && limit >= 2;
    // 4、生产顺序翻页；smoke 只读首页和末页（可加中间页），且显式标记 partial。
    const numbers = sampled
      ? [...new Set([1, ...(limit >= 3 ? [Math.ceil(count / 2)] : []), count])]
      : Array.from({ length: limit }, (_, index) => index + 1);
    const boundary = new PageBoundary();
    let stalled = false;
    for (const number of numbers) {
      if (number !== 1) lastParsed = await read(number);
      if (sampled) continue;
      // 官网末页哨兵不写入页面集合，但仍作为本轮分页的终止证据。
      if (lastParsed.terminal) break;
      const step = boundary.advance(
        lastParsed.records.map((row) => row.id),
        size,
      );
      stalled = step === 'pagination_not_advanced';
      if (step !== 'next') break;
    }
    const complete = !sampled && (lastParsed.terminal === true || lastParsed.records.length < size);
    return validateKuaishouCollection(
      {
        pages,
        coverage: complete ? 'complete' : 'partial',
        diagnostics: {
          reason: stalled
            ? 'pagination_not_advanced'
            : complete
              ? null
              : sampled
                ? 'sampled_pages'
                : 'maximum_pages_reached',
          retryable: false,
        },
      },
      key,
      size,
    );
  } catch (error) {
    if (error instanceof SourceError) throw error;
    throw new SourceError('temporary', 'Kuaishou browser collection failed.');
  } finally {
    signal.removeEventListener('abort', closeOnAbort);
    await page.close().catch(() => undefined);
  }
}
