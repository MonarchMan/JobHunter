import { setTimeout as delay } from 'node:timers/promises';
import type { Page } from 'playwright';
import {
  SourceError,
  type SourcePageCollection,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import {
  mokaSites,
  mokaEntry,
  parseMokaPage,
  parseMokaJob,
  supportsMokaCategory,
  validateMokaCollection,
  type MokaKey,
} from './protocol.js';
import { mokaRuntimeReady, invokeMoka } from './native.js';
import { checkMokaNavigation, withMokaRequest } from './navigation.js';
import { mokaPageSize } from '../../catalog/official-page-size.js';
import { runBrowserRequest } from '../browser/collector.js';

/** 在单个隔离匿名页面串行采集官方列表及必需正文，网络和详情调用均有截止时间。 */
export async function collectMokaJobs(
  page: Page,
  request: SourcePageCollectionRequest,
): Promise<SourcePageCollection> {
  if (!Object.hasOwn(mokaSites, request.sourceKey))
    throw new SourceError('parse_changed', 'Unknown Moka source.');
  const key = request.sourceKey as MokaKey;
  const site = mokaSites[key];
  const entry = mokaEntry(key);
  const origin = new URL(entry);
  if (
    request.url !== entry ||
    !request.allowedHosts.includes(origin.hostname) ||
    request.pageSize !== mokaPageSize ||
    request.listEndpointPath !== '/api/outer/ats-apply/website/jobs/v2'
  )
    throw new SourceError('parse_changed', 'Moka browser request identity differs.');
  const signal = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(request.operationTimeoutMs ?? 3600000),
  ]);
  const close = (): void => {
    void page.close().catch(() => undefined);
  };
  signal.addEventListener('abort', close, { once: true });
  let last = Date.now();
  const limit = mokaPageSize;
  const selectedIds =
    !request.probe && supportsMokaCategory(key) && request.categoryIds?.length
      ? request.categoryIds
      : undefined;
  /** 仅调官网已核实的列表与详情，限流在会话内连续执行，失败不回显内部响应。 */
  const invoke = async (input: {
    operation: 'list' | 'detail';
    page?: number;
    id?: string;
    categoryIds?: readonly string[];
  }): Promise<unknown> => {
    await delay(
      Math.max(0, last + Math.max(1000, request.minimumRequestIntervalMs ?? 0) - Date.now()),
      undefined,
      { signal },
    );
    const path =
      input.operation === 'list' ? request.listEndpointPath : '/api/outer/ats-apply/website/job';
    const url = new URL(path, entry);
    const args = {
      orgId: site.orgId,
      siteId: site.siteId,
      site: site.site,
      limit,
      ...(input.operation === 'list' && selectedIds ? { categoryIds: selectedIds } : {}),
      ...input,
    };
    const result = await runBrowserRequest(
      request,
      signal,
      () => {
        last = Date.now();
        return withMokaRequest(page, url, () => page.evaluate(invokeMoka, args));
      },
      close,
    );
    if (Buffer.byteLength(JSON.stringify(result)) > request.maximumResponseBytes)
      throw new SourceError('parse_changed', 'Moka public response exceeds size limit.');
    return result;
  };
  try {
    // 1、正常加载官方页面；2、使用其公开 HTTP 客户端，不重放匿名签名或解密代码。
    const navigation = await runBrowserRequest(request, signal, () => {
      last = Date.now();
      return page.goto(entry.replace('#/jobs', '#/'), {
        waitUntil: 'domcontentloaded',
        timeout: request.timeoutMs,
      });
    });
    if (new URL(page.url()).origin !== origin.origin)
      throw new SourceError('access_blocked', 'Moka browser left the official host.');
    await checkMokaNavigation(page, navigation);
    const ready = await page.waitForFunction(mokaRuntimeReady, undefined, {
      timeout: request.timeoutMs,
    });
    await ready.dispose();
    const pages: SourcePageCollection['pages'][number][] = [];
    let terminal = false;
    let previous = '';
    let stalled = false;
    // 3、每个入口完整分页；仅在列表和详情的招聘性质一致时才允许按分区预筛详情。
    const target = site.channel === 'intern' ? 'internship' : site.channel;
    const classified =
      'listedInternRole' in site ||
      'projects' in site ||
      'explicitInternRole' in site ||
      site.orgId === 'quectel' ||
      (site.orgId === 'jsfund' && site.site === 'social');
    for (let number = 1; number <= request.maximumPages; number++) {
      const parsed = parseMokaPage(await invoke({ operation: 'list', page: number }), key);
      const records = [];
      for (const listed of parsed.records) {
        let job = listed;
        const selected = !classified || listed.category === target;
        if (!request.probe && selected && job.status === 'open' && !job.description) {
          job = parseMokaJob(await invoke({ operation: 'detail', id: listed.id }), key, true);
          if (job.id !== listed.id)
            throw new SourceError('parse_changed', 'Moka detail identity differs.');
          // 补正文时保留列表的发布时间和可筛选的分类编号，详情不一定重复提供这两项。
          if (listed.publishedAtMs !== undefined)
            job = { ...job, publishedAtMs: listed.publishedAtMs };
          if (listed.categoryId) job = { ...job, categoryId: listed.categoryId };
          if (classified && job.category !== listed.category)
            throw new SourceError('parse_changed', 'Moka detail category differs from listing.');
        }
        records.push(job);
      }
      pages.push({
        page: number,
        url: entry,
        records,
        total: parsed.total,
        capturedAt: Date.now(),
      });
      if (records.length > limit)
        throw new SourceError('parse_changed', 'Moka page exceeds requested capacity.');
      if (records.length < limit) {
        terminal = true;
        break;
      }
      const fingerprint = JSON.stringify(records.map((j) => j.id).sort());
      if (fingerprint === previous) {
        stalled = true;
        break;
      }
      previous = fingerprint;
    }
    const reason = stalled ? 'pagination_not_advanced' : terminal ? null : 'maximum_pages_reached';
    return validateMokaCollection({
      pages,
      coverage: reason ? 'partial' : 'complete',
      diagnostics: { reason, retryable: false },
    });
  } catch (error) {
    if (error instanceof SourceError) throw error;
    // Chromium 导航和页面内请求以不同文本报告连接故障，均交给任务调度器重试。
    const networkFailure =
      error instanceof Error &&
      (error.name === 'TimeoutError' ||
        /net::ERR_(?:CONNECTION_\w+|NAME_NOT_RESOLVED|TIMED_OUT|NETWORK_CHANGED|INTERNET_DISCONNECTED|PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED)|\b(?:Failed to fetch|Network Error|ECONNRESET|ETIMEDOUT)\b/iu.test(
          error.message,
        ));
    throw new SourceError(
      signal.aborted || page.isClosed() || networkFailure ? 'temporary' : 'parse_changed',
      'Moka official browser collection failed.',
      { cause: error },
    );
  } finally {
    signal.removeEventListener('abort', close);
    await page.close().catch(() => undefined);
  }
}
