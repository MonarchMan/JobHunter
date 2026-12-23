import { setTimeout as delay } from 'node:timers/promises';
import type { Page } from 'playwright';
import {
  SourceError,
  type SourcePageCollection,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { djiSites, parseDjiPage } from './protocol.js';
import { mokaPageSize } from '../../catalog/official-page-size.js';
import { djiRuntimeReady, invokeDjiList } from './native.js';
import type { BrowserCollectionOptions } from '../../shared/browser/collector.js';
import { checkMokaNavigation, withMokaRequest } from '../../shared/moka/navigation.js';

/** 浏览器执行公开列表客户端，逐页保留容量/总数证据；页面生命周期由 Worker 管理。 */
export async function collectDjiPages(
  page: Page,
  request: SourcePageCollectionRequest,
  options: BrowserCollectionOptions,
): Promise<SourcePageCollection> {
  const channel =
    request.sourceKey === 'dji.intern'
      ? 'intern'
      : request.sourceKey === 'dji.campus'
        ? 'campus'
        : request.sourceKey === 'dji.social'
          ? 'social'
          : null;
  if (
    !channel ||
    request.url !== djiSites[channel] ||
    request.allowedHosts.length !== 1 ||
    request.allowedHosts[0] !== 'apply.careers.dji.com' ||
    request.pageSize !== mokaPageSize ||
    request.listEndpointPath !== '/api/outer/ats-apply/website/jobs/v2'
  )
    throw new SourceError('parse_changed', 'DJI browser request identity differs.');
  const signal = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(request.operationTimeoutMs ?? 300000),
  ]);
  const close = (): void => {
    void page.close().catch(() => undefined);
  };
  signal.addEventListener('abort', close, { once: true });
  try {
    if (signal.aborted) throw new SourceError('temporary', 'DJI collection aborted.');
    // 1、普通匿名页面初始化官方客户端；不提取密钥或复用用户会话。
    const navigation = await page.goto(request.url, {
      waitUntil: 'domcontentloaded',
      timeout: request.timeoutMs,
    });
    if (new URL(page.url()).hostname !== 'apply.careers.dji.com')
      throw new SourceError('access_blocked', 'DJI browser left official host.');
    await checkMokaNavigation(page, navigation);
    await page.waitForFunction(djiRuntimeReady, undefined, { timeout: request.timeoutMs });
    const pages: SourcePageCollection['pages'][number][] = [];
    const ids = new Set<string>();
    let total: number | null = null;
    let changed = false;
    let duplicates = 0;
    let inactive = 0;
    const pageCounts: { page: number; total: number; returned: number; duplicateIds: number }[] =
      [];
    let previous = '';
    let reason: string | null = 'maximum_pages_reached';
    const maximum = Math.min(request.maximumPages, options.maximumPages ?? request.maximumPages);
    // 2、每页和首个主动请求均间隔至少一秒，短页确认边界，重复页不得算成功。
    for (let number = 1; number <= maximum; number++) {
      await delay(Math.max(1000, request.minimumRequestIntervalMs ?? 0), undefined, { signal });
      await request.beforeRequest?.(signal);
      const timer = setTimeout(close, request.timeoutMs);
      let result: unknown;
      try {
        const args = {
          channel,
          page: number,
          limit: mokaPageSize,
          ...(!request.probe && request.categoryIds?.length
            ? { categoryIds: request.categoryIds }
            : {}),
        } as const;
        const url = new URL(request.listEndpointPath, request.url);
        result = await withMokaRequest(page, url, () => page.evaluate(invokeDjiList, args));
      } finally {
        clearTimeout(timer);
      }
      if (Buffer.byteLength(JSON.stringify(result)) > request.maximumResponseBytes)
        throw new SourceError('parse_changed', 'DJI page exceeds size limit.');
      const data = parseDjiPage(result);
      if (data.records.length > mokaPageSize)
        throw new SourceError('parse_changed', 'DJI page capacity differs.');
      total ??= data.total;
      changed ||= total !== data.total;
      const previousDuplicates = duplicates;
      for (const row of data.records) {
        if (ids.has(row.id)) duplicates++;
        ids.add(row.id);
      }
      // 原始分页计数先校验；暂停/关闭职位不是在招职位，不能因排除它们而提前结束分页。
      inactive += data.records.filter((row) => row.status !== 'open').length;
      pageCounts.push({
        page: number,
        total: data.total,
        returned: data.records.length,
        duplicateIds: duplicates - previousDuplicates,
      });
      const output = {
        page: number,
        url: request.url,
        records: data.records.filter((row) => row.status === 'open'),
        total: data.total,
        capturedAt: Date.now(),
      };
      if (request.onPage) await request.onPage(output);
      else pages.push(output);
      if (data.records.length < mokaPageSize) {
        reason = null;
        break;
      }
      const fingerprint = JSON.stringify(data.records.map((row) => row.id).sort());
      if (fingerprint === previous) {
        reason = 'pagination_not_advanced';
        break;
      }
      previous = fingerprint;
    }
    return {
      pages,
      coverage: reason ? 'partial' : 'complete',
      diagnostics: {
        reason,
        retryable: false,
        expectedCount: total === null ? null : total - inactive,
        pageCounts,
        duplicateIds: duplicates,
        totalChanged: changed,
        absenceReliable: reason === null && !duplicates && !changed && ids.size === total,
      },
    };
  } catch (error) {
    if (error instanceof SourceError) throw error;
    throw new SourceError('temporary', 'DJI official browser collection failed.', { cause: error });
  } finally {
    signal.removeEventListener('abort', close);
    await page.close().catch(() => undefined);
  }
}
