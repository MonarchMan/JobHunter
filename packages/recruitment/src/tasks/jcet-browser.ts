import { setTimeout as delay } from 'node:timers/promises';
import type { Page } from 'playwright';
import {
  SourceError,
  type SourcePageCollection,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import {
  jcetSapEntry,
  jcetSapReady,
  invokeJcetSap,
  parseJcetSapPage,
} from '@jobhunter/recruitment';

/** 正常匿名 SAP 页面仅采集公开列表，原始身份总数在详情处理前验证。 */
export async function collectJcetSap(
  page: Page,
  request: SourcePageCollectionRequest,
): Promise<SourcePageCollection> {
  if (
    request.sourceKey !== 'jcet.social' ||
    request.url !== jcetSapEntry ||
    request.pageSize !== 150 ||
    !request.allowedHosts.includes('career15.sapsf.cn')
  )
    throw new SourceError('parse_changed', 'JCET browser request identity differs.');
  const signal = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(request.operationTimeoutMs ?? 3600000),
  ]);
  const close = (): void => {
    void page.close().catch(() => undefined);
  };
  signal.addEventListener('abort', close, { once: true });
  try {
    // 1、使用官方正常页面加载的客户端；2、只传分页排序参数，不传岗位密钥或会话参数。
    await page.goto(jcetSapEntry, { waitUntil: 'domcontentloaded', timeout: request.timeoutMs });
    if (new URL(page.url()).hostname !== 'career15.sapsf.cn')
      throw new SourceError('access_blocked', 'JCET browser left the official host.');
    await page.waitForFunction(jcetSapReady, undefined, { timeout: request.timeoutMs });
    const pages: SourcePageCollection['pages'][number][] = [];
    const seen = new Set<string>();
    let total: number | null = null;
    let duplicates = 0;
    let changed = false;
    let terminal = false;
    let stalled = false;
    let previous = '';
    // 3、额外短页确认终止，遇到重复满页或预算截断保留部分覆盖。
    for (let number = 1; number <= request.maximumPages; number++) {
      await delay(Math.max(1000, request.minimumRequestIntervalMs ?? 0), undefined, { signal });
      const timer = setTimeout(close, request.timeoutMs);
      let raw: unknown;
      try {
        raw = await page.evaluate(invokeJcetSap, number);
      } finally {
        clearTimeout(timer);
      }
      if (Buffer.byteLength(JSON.stringify(raw)) > request.maximumResponseBytes)
        throw new SourceError('parse_changed', 'JCET SAP list exceeds response limit.');
      const parsed = parseJcetSapPage(raw, number);
      total ??= parsed.total;
      changed ||= parsed.total !== total;
      for (const job of parsed.records) {
        if (seen.has(job.id)) duplicates++;
        seen.add(job.id);
      }
      pages.push({
        page: number,
        url: jcetSapEntry,
        records: parsed.records,
        total: parsed.total,
        capturedAt: Date.now(),
      });
      if (parsed.records.length < 150) {
        terminal = true;
        break;
      }
      const fingerprint = JSON.stringify(parsed.records.map((job) => job.id).sort());
      if (fingerprint === previous) {
        stalled = true;
        break;
      }
      previous = fingerprint;
    }
    const reason = stalled
      ? 'pagination_not_advanced'
      : !terminal
        ? 'maximum_pages_reached'
        : changed
          ? 'total_changed'
          : duplicates
            ? 'duplicate_ids'
            : seen.size !== total
              ? 'total_mismatch'
              : null;
    return {
      pages,
      coverage: reason ? 'partial' : 'complete',
      diagnostics: {
        reason,
        retryable: false,
        expectedCount: total,
        discoveredCount: seen.size,
        duplicateIds: duplicates,
        totalChanged: changed,
        absenceReliable: !reason,
      },
    };
  } catch (error) {
    if (error instanceof SourceError) throw error;
    throw new SourceError(
      signal.aborted || page.isClosed() ? 'temporary' : 'parse_changed',
      'JCET official browser collection failed.',
    );
  } finally {
    signal.removeEventListener('abort', close);
    await page.close().catch(() => undefined);
  }
}
