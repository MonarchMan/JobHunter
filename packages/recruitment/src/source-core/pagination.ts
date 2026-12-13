import type { DiscoveredJob, DiscoveryEvent } from './contract.js';
import { SourceError } from './errors.js';

/** 每个独立列表维护一个边界。先用原始行数判断末页，连续重复的非终页按停滞处理。 */
export class PageBoundary {
  #previous: string | null = null;

  public advance(
    ids: readonly (string | null)[],
    capacity: number,
    hasNext?: boolean,
  ): 'next' | 'terminal' | 'pagination_not_advanced' | 'invalid_page_boundary' {
    if (!Number.isSafeInteger(capacity) || capacity < 1 || ids.length > capacity)
      return 'invalid_page_boundary';
    if (hasNext === false || (hasNext === undefined && ids.length < capacity)) return 'terminal';
    const key = JSON.stringify([...ids].sort());
    if (key === this.#previous) return 'pagination_not_advanced';
    this.#previous = key;
    return 'next';
  }
}

/** 页码从 1 开始。身份无法确认时保留空位，防止过滤导致假短页。 */
interface JobPage {
  readonly jobs: readonly (DiscoveredJob | null)[];
  readonly total: number | null;
  readonly hasNext?: boolean;
  readonly validBoundary?: boolean;
}

/** 串行采集独立列表。总数只作参考，重复及总数漂移均不触发退化。 */
export async function* discoverNumberedPages(
  signal: AbortSignal,
  pageSize: number,
  read: (page: number) => Promise<JobPage>,
  maximum = 1000,
): AsyncIterable<DiscoveryEvent> {
  const boundary = new PageBoundary();
  const seen = new Set<string>();
  let duplicateIds = 0;
  let expectedCount: number | null = null;
  let totalChanged = false;
  let reason: string | null = null;
  let fetchedPages = 0;
  for (let page = 1; page <= maximum; page++) {
    if (signal.aborted) throw new SourceError('temporary', 'Discovery was aborted.');
    const result = await read(page);
    fetchedPages++;
    if (page === 1) expectedCount = result.total;
    totalChanged ||= expectedCount !== result.total;
    const step = boundary.advance(
      result.jobs.map((job) => job?.externalJobId ?? null),
      pageSize,
      result.hasNext,
    );
    if (result.validBoundary === false || step === 'invalid_page_boundary') {
      reason = 'invalid_page_boundary';
      break;
    }
    for (const job of result.jobs) {
      if (!job) {
        reason = 'missing_job_identity';
        continue;
      }
      if (seen.has(job.externalJobId)) {
        duplicateIds++;
        continue;
      }
      seen.add(job.externalJobId);
      yield { type: 'job', job };
    }
    yield { type: 'page', page, discoveredCount: seen.size };
    if (step === 'terminal') break;
    if (step !== 'next' || page === maximum) {
      reason = step === 'next' ? 'maximum_pages_reached' : step;
      break;
    }
  }
  yield {
    type: 'complete',
    coverage: reason ? 'partial' : 'complete',
    pages: fetchedPages,
    cursor: null,
    discoveredCount: seen.size,
    diagnostics: {
      reason,
      retryable: false,
      expectedCount,
      fetchedPages,
      duplicateIds,
      totalChanged,
      expectedPages: expectedCount === null ? null : Math.ceil(expectedCount / pageSize),
      discoveredCount: seen.size,
      absenceReliable: !reason && !duplicateIds && !totalChanged && seen.size === expectedCount,
    },
  };
}
