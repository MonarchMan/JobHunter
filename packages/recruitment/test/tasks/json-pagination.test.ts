import { assertExamples } from '../../../../scripts/test/examples.js';
import type { Page } from 'playwright';
import { describe, expect, it } from 'vitest';
import { collectJsonPages } from '@jobhunter/recruitment/tasks/browser-source';
import { SourcePageStream } from '@jobhunter/recruitment/source-contracts';
import type {
  SourcePageCollectionRequest,
  SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';

/** 合成两页官网响应，保留 jobId 与发布 ID 不同的事实，不访问网络。 */
function fixture(
  options: {
    sampled?: boolean;
    onClose?: (aborted: boolean) => void;
    status?: number;
    replayStatus?: number;
    beforeRequest?: () => Promise<void>;
    maximumResponseBytes?: number;
    sharedJob?: boolean;
    many?: boolean;
    netease?: boolean;
    pageCount?: number;
    maximumPages?: number;
    secondTotal?: number;
    businessFailure?: number;
    empty?: boolean;
    noStatus?: boolean;
    invalidTotal?: boolean;
    missingId?: boolean;
    overlap?: 'same-page' | 'earlier-page';
  } = {},
): { calls: number[]; run: () => Promise<SourcePageCollection>; stream: SourcePageStream } {
  const calls: number[] = [];
  const total = options.pageCount ? options.pageCount * 2 : options.many ? 10 : 4;
  const url = options.netease
    ? 'https://hr.163.com/api/hr163/position/queryPage'
    : 'https://hr.xiaomi.com/website/api/agent/searchJobPage?pageNum=1&pageSize=2&type=3';
  /** 按页码生成包含跨页重复的响应。 */
  function response(number: number): {
    code?: number;
    data: { total: number | null; list: { id: string; jobPostId: string; jobId: string }[] };
  } {
    let ids = number === 1 ? ['a', 'b'] : ['b', 'd'];
    if (options.overlap) {
      const overlappingPages = [
        ['a', 'b'],
        ['c', 'd'],
        ['b', 'a'],
      ];
      ids =
        options.overlap === 'same-page'
          ? number <= 2
            ? ['a', 'b']
            : []
          : (overlappingPages[number - 1] ?? []);
    } else if (options.many || options.pageCount) ids = ['a', `page-${String(number)}`];
    else if (options.sharedJob) ids = number === 1 ? ['a', 'b'] : ['c', 'd'];
    if (!options.overlap && number > (options.pageCount ?? (options.many ? 5 : 2))) ids = [];
    const failed = options.businessFailure === number;
    if (options.empty || failed) ids = [];
    return {
      ...(options.noStatus ? {} : { code: failed ? 500 : options.netease ? 200 : 0 }),
      data: {
        total: options.invalidTotal
          ? null
          : options.empty || failed
            ? 0
            : number === 2
              ? (options.secondTotal ?? total)
              : total,
        list: ids.map((id) => ({
          id,
          jobPostId: options.missingId && id === 'b' ? '' : id,
          jobId: options.sharedJob ? 'shared-job' : `job-${id}`,
        })),
      },
    };
  }
  const page = {
    goto: () => Promise.resolve(undefined),
    url: () => url,
    waitForResponse: () =>
      Promise.resolve({
        url: () => url,
        status: () => options.status ?? 200,
        headers: () => ({ 'retry-after': '5' }),
        request: () => ({
          method: () => (options.netease ? 'POST' : 'GET'),
          headers: () => ({}),
          postData: () => null,
          postDataJSON: () => ({ currentPage: 1, pageSize: 2 }),
        }),
        json: () => Promise.resolve(response(1)),
      }),
    evaluate: (
      _fn: unknown,
      input: { target: { url: string; body: { currentPage?: number } } },
    ) => {
      const number = options.netease
        ? Number(input.target.body.currentPage)
        : Number(new URL(input.target.url).searchParams.get('pageNum'));
      calls.push(number);
      return Promise.resolve({
        url: input.target.url,
        status: options.replayStatus ?? 200,
        body: response(number),
      });
    },
  } as unknown as Page;
  const request: SourcePageCollectionRequest = {
    sourceKey: options.netease ? 'netease.mixed' : 'xiaomi.intern',
    requestId: 'fixture',
    url,
    allowedHosts: [new URL(url).hostname],
    signal: new AbortController().signal,
    timeoutMs: 1000,
    maximumPages: options.maximumPages ?? 40,
    maximumResponseBytes: options.maximumResponseBytes ?? 100_000,
    ...(options.beforeRequest ? { beforeRequest: options.beforeRequest } : {}),
    pageSize: 2,
    responseShape: options.netease ? 'netease-jobs' : 'xiaomi-jobs',
    listEndpointPath: new URL(url).pathname,
  };
  return {
    calls,
    stream: new SourcePageStream(
      {
        snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
        collect: async (input) => {
          try {
            const result = await collectJsonPages(page, input, {});
            expect(result.pages).toHaveLength(0);
            return result;
          } finally {
            options.onClose?.(input.signal.aborted);
          }
        },
      },
      request,
    ),
    run: () =>
      collectJsonPages(
        page,
        request,
        options.sampled ? { maximumPages: 1, pageSampling: 'first-last' } : {},
      ),
  };
}

describe('浏览器分页交付', () => {
  it('消费当前页之后才翻页，不缓存已交付的页面，覆盖证据与整批采集一致', async () => {
    const h = fixture();
    const ids: string[] = [];
    for await (const item of h.stream) {
      expect(h.calls).toHaveLength(item.page - 1);
      ids.push(...item.records.map((row) => String(row.id)));
    }
    expect(ids).toEqual(['a', 'b', 'b', 'd']);
    expect(h.calls).toEqual([2, 3]);
    const batch = await fixture().run();
    expect(h.stream.summary).toEqual({
      coverage: batch.coverage,
      diagnostics: batch.diagnostics,
      fetchedPages: 3,
    });
  });
  it('后页失败保留已交付的第一页，不返回完整覆盖', async () => {
    const h = fixture({ businessFailure: 2 });
    const iterator = h.stream[Symbol.asyncIterator]();
    await expect(iterator.next()).resolves.toMatchObject({ done: false, value: { page: 1 } });
    expect(h.calls).toEqual([]);
    await expect(iterator.next()).rejects.toMatchObject({ category: 'parse_changed' });
    expect(h.calls).toEqual([2]);
    expect(() => h.stream.summary).toThrow('not finished');
  });
  it('中途停止消费时取消浏览器并等待清理，不触发下一页', async () => {
    const closed: boolean[] = [];
    const h = fixture({
      onClose: (aborted) => {
        closed.push(aborted);
      },
    });
    for await (const item of h.stream) {
      expect(item.page).toBe(1);
      break;
    }
    expect(closed).toEqual([true]);
    expect(h.calls).toEqual([]);
  });
});

describe('浏览器列表的传输边界', () => {
  it('每次翻页和终页探测都先取令牌', async () => {
    let tokens = 0;
    const h = fixture({
      beforeRequest: () => {
        tokens++;
        return Promise.resolve();
      },
    });
    await h.run();
    expect(h.calls).toEqual([2, 3]);
    expect(tokens).toBe(2);
  });
  it('首页和翻页使用相同错误分类，保留限流恢复时间', async () => {
    await expect(fixture({ status: 429 }).run()).rejects.toMatchObject({
      category: 'rate_limited',
      retryAfterAt: expect.any(Number) as number,
    });
    await expect(fixture({ status: 403 }).run()).rejects.toMatchObject({
      category: 'access_blocked',
    });
    await expect(fixture({ replayStatus: 503 }).run()).rejects.toMatchObject({
      category: 'temporary',
    });
    await expect(fixture({ maximumResponseBytes: 10 }).run()).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });
});

describe('Xiaomi publication identity and duplicate diagnostics', () => {
  it('缺失发布 ID 不借用 jobId，继续读取同页和下一页并禁用本轮下架', async () => {
    const h = fixture({ missingId: true, sharedJob: true });
    const result = await h.run();
    expect(h.calls).toEqual([2, 3]);
    expect(result.pages.flatMap((page) => page.records.map((row) => row.id))).toEqual([
      'a',
      'c',
      'd',
    ]);
    expect(result).toMatchObject({
      coverage: 'partial',
      diagnostics: { reason: 'missing_job_identity', absenceReliable: false },
    });
  });
  it('首屏和后续分页均拒绝伪装成空列表的业务失败', async () => {
    for (const businessFailure of [1, 2])
      await expect(fixture({ businessFailure }).run()).rejects.toMatchObject({
        category: 'parse_changed',
      });
    await expect(fixture({ empty: true, noStatus: true }).run()).rejects.toMatchObject({
      category: 'parse_changed',
    });
    await expect(fixture({ empty: true, invalidTotal: true }).run()).rejects.toMatchObject({
      category: 'parse_changed',
    });
    expect(await fixture({ empty: true }).run()).toMatchObject({
      coverage: 'complete',
      diagnostics: { discoveredCount: 0, absenceReliable: true },
    });
  });
  it('keeps distinct publications sharing a jobId without false duplicate warnings', async () => {
    const h = fixture({ sharedJob: true });
    const result = await h.run();
    expect(result.coverage).toBe('complete');
    expect(result.diagnostics).toMatchObject({ duplicateIds: 0, discoveredCount: 4 });
    expect(h.calls).toEqual([2, 3]);
  });
  it('preserves persistent duplicates and their page evidence', async () => {
    const h = fixture();
    const result = await h.run();
    expect(result.coverage).toBe('complete');
    expect(result.diagnostics).toMatchObject({
      reason: null,
      absenceReliable: false,
      duplicateIds: 1,
      discoveredCount: 3,
      duplicateJobSamples: [{ id: 'b', pages: [1, 2] }],
    });
    expect(h.calls).toEqual([2, 3]);
  });
  assertExamples([3, 5])(
    'ignores reference total discrepancies after valid pagination: %s',
    async (secondTotal) => {
      const result = await fixture({ secondTotal }).run();
      expect(result.coverage).toBe('complete');
      expect(result.diagnostics).toMatchObject({ reason: null, absenceReliable: false });
    },
  );
  assertExamples([
    ['same-page', 'partial', 'pagination_not_advanced', [2]],
    ['earlier-page', 'complete', null, [2, 3, 4]],
  ] as const)(
    'distinguishes a repeated full page from overlap with an earlier page: %s',
    async (overlap, coverage, reason, calls) => {
      const h = fixture({ overlap });
      expect(await h.run()).toMatchObject({
        coverage,
        diagnostics: { reason, duplicateIds: 2, absenceReliable: false },
      });
      expect(h.calls).toEqual(calls);
    },
  );
  it('does not replay sampled collections', async () => {
    const h = fixture({ sampled: true });
    const result = await h.run();
    expect(result.diagnostics?.reason).toBe('sampled_pages');
    expect(h.calls).toEqual([]);
  });
  it('does not replay when several pages contain duplicates', async () => {
    const h = fixture({ many: true });
    const result = await h.run();
    expect(result.coverage).toBe('complete');
    expect(result.diagnostics).toMatchObject({ duplicateIds: 4, absenceReliable: false });
    expect(h.calls).toEqual([2, 3, 4, 5, 6]);
  });
});

describe('Netease actual unique count policy', () => {
  it('accepts duplicate records without replay or count warnings', async () => {
    const h = fixture({ netease: true });
    const result = await h.run();
    expect(h.calls).toEqual([2, 3]);
    expect(result.coverage).toBe('complete');
    expect(result.diagnostics).toMatchObject({
      reason: null,
      expectedCount: 4,
      discoveredCount: 3,
      duplicateIds: 1,
      absenceReliable: false,
    });
    expect(result.diagnostics?.recheckedPages).toBeUndefined();
  });
  assertExamples([3, 5])('uses total %s only as a page-count reference', async (secondTotal) => {
    const result = await fixture({ netease: true, secondTotal }).run();
    expect(result.coverage).toBe('complete');
    expect(result.diagnostics?.reason).toBeNull();
    expect(result.diagnostics?.absenceReliable).toBe(false);
  });
  it('does not replay even when many pages contain duplicates', async () => {
    const h = fixture({ netease: true, pageCount: 34 });
    const result = await h.run();
    expect(result.coverage).toBe('complete');
    expect(result.diagnostics?.recheckedPages).toBeUndefined();
    expect(h.calls).toHaveLength(34);
  });
  it('does not recheck truncated collections', async () => {
    const h = fixture({ netease: true, pageCount: 3, maximumPages: 2 });
    const result = await h.run();
    expect(result.diagnostics?.reason).toBe('maximum_pages_reached');
    expect(result.diagnostics?.recheckedPages).toBeUndefined();
    expect(h.calls).toEqual([2]);
  });
});
