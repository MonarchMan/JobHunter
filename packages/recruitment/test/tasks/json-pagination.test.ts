import { assertExamples } from '../../../../scripts/test/examples.js';
import type { Page } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import { AsyncSemaphore } from '@jobhunter/common/tasks';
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
    landing?: string;
    allowedHosts?: string[];
    responseError?: Error;
    initialStatuses?: number[];
    onClose?: (aborted: boolean) => void;
    status?: number;
    replayStatus?: number;
    redirectReplayToFirst?: boolean;
    runRequest?: SourcePageCollectionRequest['runRequest'];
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
): {
  calls: number[];
  initialResponseCount: () => number;
  run: () => Promise<SourcePageCollection>;
  stream: SourcePageStream;
} {
  const calls: number[] = [];
  let initialResponses = 0;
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
    url: () => options.landing ?? url,
    waitForResponse: () => {
      const status = options.initialStatuses?.[initialResponses] ?? options.status ?? 200;
      initialResponses += 1;
      return options.responseError
        ? Promise.reject(options.responseError)
        : Promise.resolve({
            url: () => url,
            status: () => status,
            headers: () => ({ 'retry-after': '5' }),
            request: () => ({
              method: () => (options.netease ? 'POST' : 'GET'),
              headers: () => ({}),
              postData: () => null,
              postDataJSON: () => ({ currentPage: 1, pageSize: 2 }),
            }),
            json: () => Promise.resolve(response(1)),
          });
    },
    evaluate: (
      _fn: unknown,
      input: { target: { url: string; body: { currentPage?: number } } },
    ) => {
      const number = options.netease
        ? Number(input.target.body.currentPage)
        : Number(new URL(input.target.url).searchParams.get('pageNum'));
      calls.push(number);
      return Promise.resolve({
        url: options.redirectReplayToFirst ? url : input.target.url,
        status: options.replayStatus ?? 200,
        body: response(number),
      });
    },
  } as unknown as Page;
  const request: SourcePageCollectionRequest = {
    sourceKey: options.netease ? 'netease.mixed' : 'xiaomi.intern',
    requestId: 'fixture',
    url,
    allowedHosts: options.allowedHosts ?? [new URL(url).hostname],
    signal: new AbortController().signal,
    timeoutMs: 1000,
    maximumPages: options.maximumPages ?? 40,
    maximumResponseBytes: options.maximumResponseBytes ?? 100_000,
    ...(options.runRequest ? { runRequest: options.runRequest } : {}),
    pageSize: 2,
    responseShape: options.netease ? 'netease-jobs' : 'xiaomi-jobs',
    listEndpointPath: new URL(url).pathname,
  };
  return {
    calls,
    initialResponseCount: () => initialResponses,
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
  it('首次空 405 后接受官网对同一列表请求的立即重试', async () => {
    for (const statuses of [
      [405, 200],
      [405, 405, 200],
      [405, 405, 405, 200],
    ]) {
      const h = fixture({ initialStatuses: statuses });
      await expect(h.run()).resolves.toMatchObject({
        coverage: 'complete',
        diagnostics: { discoveredCount: 3 },
      });
      expect(h.initialResponseCount()).toBe(statuses.length);
    }
  });

  it('首页连续 405 耗尽官网重试窗口后报告临时网络错误，其他 4xx 保持原分类', async () => {
    const repeated = fixture({ initialStatuses: [405, 405, 405, 405, 200] });
    await expect(repeated.run()).rejects.toMatchObject({
      category: 'temporary',
      safeDiagnostic: 'Official source returned HTTP 405.',
    });
    expect(repeated.initialResponseCount()).toBe(4);

    const other = fixture({ initialStatuses: [400, 200] });
    await expect(other.run()).rejects.toMatchObject({ category: 'parse_changed' });
    expect(other.initialResponseCount()).toBe(1);
  });

  it('第二页 405 保留状态码并终止分页，不在采集器中额外重试', async () => {
    const h = fixture({ replayStatus: 405 });
    await expect(h.run()).rejects.toMatchObject({
      category: 'temporary',
      safeDiagnostic: 'Official source returned HTTP 405.',
    });
    expect(h.calls).toEqual([2]);
  });

  it('官网跳转后复用实际接口，校验阿里控股范围并按配置重读首页', async () => {
    const catalogOrigin = 'https://new.example.com';
    const input: SourcePageCollectionRequest = {
      sourceKey: 'alibaba.social',
      requestId: 'test',
      url: 'https://old.example.com/list?circleCodes=60000',
      allowedHosts: ['old.example.com', 'api.example.com'],
      catalogOrigin,
      signal: new AbortController().signal,
      timeoutMs: 1000,
      maximumPages: 2,
      maximumResponseBytes: 10000,
      pageSize: 100,
      responseShape: 'alibaba-campus',
      listEndpointPath: '/position/search',
    };
    const list = { success: true, content: { totalCount: 1, datas: [{ id: 'sample' }] } };
    const body = { pageIndex: 1, pageSize: 10, circleCodes: ['60000'] };
    const api = `${catalogOrigin}/position/search`;
    const response = {
      url: () => api,
      status: () => 200,
      headers: () => ({}),
      json: () => Promise.resolve(list),
      request: () => ({ method: () => 'POST', headers: () => ({}), postDataJSON: () => body }),
    };
    const page = {
      goto: () => Promise.resolve(),
      url: () => `${catalogOrigin}/list`,
      waitForResponse: vi.fn().mockResolvedValue(response),
      evaluate: vi.fn().mockResolvedValue({ url: api, status: 200, body: list }),
    };
    const run = (): Promise<SourcePageCollection> =>
      collectJsonPages(page as unknown as Page, input, {});
    await expect(run()).resolves.toMatchObject({
      coverage: 'complete',
      diagnostics: { discoveredCount: 1 },
    });
    expect(page.evaluate).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({
        target: { url: api, method: 'POST', body: { ...body, pageSize: 100 } },
      }),
    );
    body.circleCodes = [];
    await expect(run()).rejects.toThrow('业务集团');
    expect(page.evaluate).toHaveBeenCalledTimes(1);
  });

  it('未授权域名与等待超时分别诊断，已声明的跨域接口可正常采集', async () => {
    await expect(
      fixture({
        landing: 'https://new.example.com',
        allowedHosts: ['new.example.com', 'hr.xiaomi.com'],
      }).run(),
    ).resolves.toMatchObject({ coverage: 'complete' });
    const other = 'https://unknown.example.com/list?token=private';
    await expect(fixture({ landing: other }).run()).rejects.toMatchObject({
      category: 'parse_changed',
      safeDiagnostic: '官网跳转使用了未授权的域名：unknown.example.com。',
    });
    await expect(
      fixture({ landing: 'https://new.example.com', allowedHosts: ['new.example.com'] }).run(),
    ).rejects.toMatchObject({
      category: 'parse_changed',
      safeDiagnostic: '职位列表接口使用了未授权的域名：hr.xiaomi.com。',
    });
    const cause = Object.assign(new Error('fixture'), { name: 'TimeoutError' });
    await expect(fixture({ responseError: cause }).run()).rejects.toMatchObject({
      category: 'temporary',
      cause,
      safeDiagnostic: '等待官网职位列表响应超时。',
    });
  });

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
  it('重放跳回同域首页时按实际地址拒绝错页', async () => {
    const h = fixture({ redirectReplayToFirst: true });
    await expect(h.run()).rejects.toMatchObject({ category: 'parse_changed' });
    expect(h.calls).toEqual([2]);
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
  it('首次导航、每次翻页和终页探测都先取令牌', async () => {
    let tokens = 0;
    const h = fixture({
      runRequest: (_signal, send) => {
        tokens++;
        return send();
      },
    });
    await h.run();
    expect(h.calls).toEqual([2, 3]);
    expect(tokens).toBe(3);
  });
  it('流式交付和翻页等待不占唯一网络名额，其他来源可在间隔内发送', async () => {
    vi.useFakeTimers();
    try {
      const network = new AsyncSemaphore(1);
      const signal = new AbortController().signal;
      const order: string[] = [];
      const h = fixture({
        runRequest: (active, send) =>
          network.run(
            active,
            () => {
              order.push('page');
              return send();
            },
            { key: 'slow', requestsPerMinute: 60, burst: 1 },
          ),
      });
      const iterator = h.stream[Symbol.asyncIterator]();
      await expect(iterator.next()).resolves.toMatchObject({ value: { page: 1 } });
      expect(network.activeCount).toBe(0);
      await network.run(signal, () => Promise.resolve(order.push('consumer')));
      const second = iterator.next();
      await vi.advanceTimersByTimeAsync(999);
      expect(network.activeCount).toBe(0);
      await network.run(signal, () => Promise.resolve(order.push('other')));
      expect(order).toEqual(['page', 'consumer', 'other']);
      await vi.advanceTimersByTimeAsync(1);
      await expect(second).resolves.toMatchObject({ value: { page: 2 } });
      expect(order).toEqual(['page', 'consumer', 'other', 'page']);
      await iterator.return(undefined);
      expect(network.activeCount).toBe(0);
    } finally {
      vi.useRealTimers();
    }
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
