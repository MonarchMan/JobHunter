import { assertExamples } from '../../../../scripts/test/examples.js';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  buildBrowserPageRequest,
  createPlaywrightSourcePageClient,
  resolveBrowserExecutablePath,
  shouldReplayFirstPage,
} from '@jobhunter/recruitment/tasks/browser-source';
import type { BrowserExecutableRuntime } from '@jobhunter/common/browser/executable';
import { AsyncSemaphore } from '@jobhunter/common/tasks';
import { limitSourcePage, officialRequestPolicy } from '../../src/tasks/official-request-policy.js';
import { runBrowserRequest } from '../../src/sources/shared/browser/collector.js';

/** 构造测试输入或执行断言的辅助逻辑。 */
function runtime(overrides: Partial<BrowserExecutableRuntime> = {}): BrowserExecutableRuntime {
  return {
    platform: 'darwin',
    homeDirectory: '/Users/tester',
    exists: () => false,
    ...overrides,
  };
}

describe('browser executable resolution', () => {
  it('prefers an explicit option and then the configured environment path', () => {
    expect(
      resolveBrowserExecutablePath(
        { executablePath: '/custom/option-browser' },
        runtime({ configuredPath: '/custom/environment-browser' }),
      ),
    ).toBe('/custom/option-browser');
    expect(
      resolveBrowserExecutablePath({}, runtime({ configuredPath: '/custom/environment-browser' })),
    ).toBe('/custom/environment-browser');
  });

  it('detects Chrome and Edge in macOS system and user application directories', () => {
    const systemChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    expect(
      resolveBrowserExecutablePath({}, runtime({ exists: (path) => path === systemChrome })),
    ).toBe(systemChrome);

    const userEdge = '/Users/tester/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
    expect(resolveBrowserExecutablePath({}, runtime({ exists: (path) => path === userEdge }))).toBe(
      userEdge,
    );
  });
});

describe('browser startup diagnostics', () => {
  it('keeps a stable safe summary and retains the underlying Playwright launch error', async ({
    signal,
  }) => {
    const page = createPlaywrightSourcePageClient({
      executablePath: '/definitely-missing-jobhunter-browser',
    });

    let failure: unknown;
    try {
      await page.snapshot({
        sourceKey: 'diagnostic.fixture',
        requestId: 'browser-startup-diagnostic',
        url: 'https://example.com',
        allowedHosts: ['example.com'],
        signal: signal,
        timeoutMs: 5_000,
        maximumResponseBytes: 1_024,
      });
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(SourceError);
    expect(failure).toMatchObject({
      category: 'temporary',
      safeDiagnostic: 'Browser operation failed.',
    });
    const cause = (failure as SourceError).cause;
    expect(cause).toBeInstanceOf(Error);
    expect((cause as Error).message).toMatch(/executable doesn't exist/i);
    expect((cause as Error).message).toContain('/definitely-missing-jobhunter-browser');
  });
});

describe('browser JSON pagination', () => {
  it('keeps direction unions and original channel parameters across page requests', () => {
    const body = { cityList: [], batchId: 100, jobType: [{ code: '1' }] };
    const template = { url: 'https://example.com/jobs', headers: {}, body };
    for (const page of [1, 2]) {
      const offset = (page - 1) * 10;
      expect(
        buildBrowserPageRequest(template, 'meituan-jobs', page, offset, 10, ['11001', '11002'])
          .body,
      ).toMatchObject({
        cityList: [],
        jobType: [{ code: '2', subCode: [] }],
        jfJgList: [
          { code: '11001', subCode: [] },
          { code: '11002', subCode: [] },
        ],
      });
      expect(
        buildBrowserPageRequest(template, 'netease-jobs', page, offset, 10, ['01', '05']).body,
      ).toMatchObject({ postType: '01,05' });
      expect(
        buildBrowserPageRequest(template, 'alibaba-campus', page, offset, 10, ['11', '28']).body,
      ).toMatchObject({ subCategories: '11,28', batchId: 100 });
    }
    expect(body.jobType).toEqual([{ code: '1' }]);
  });
  it('uses configured Bilibili pageNum/pageSize without changing channel filters', () => {
    const template = {
      url: 'https://jobs.bilibili.com/api/srs/position/positionList',
      headers: {},
      body: { pageNum: 1, pageSize: 10, recruitType: 0, workTypeList: ['3'], onlyHotRecruit: 0 },
    };
    expect(buildBrowserPageRequest(template, 'bilibili-social', 11, 500, 50)).toMatchObject({
      method: 'POST',
      body: { pageNum: 11, pageSize: 50, recruitType: 0, workTypeList: ['3'], onlyHotRecruit: 0 },
    });
    expect(template.body.pageNum).toBe(1);
    expect(template.body.pageSize).toBe(10);
  });
  assertExamples(['bilibili-campus', 'bilibili-intern'] as const)(
    'preserves %s channel filters during replay',
    (shape) => {
      const body = {
        pageNum: 1,
        pageSize: 10,
        recruitType: null,
        positionTypeList: [shape === 'bilibili-intern' ? '0' : '3'],
        practiceTypes: [],
      };
      const target = buildBrowserPageRequest(
        { url: 'https://jobs.bilibili.com/api/campus/position/positionList', headers: {}, body },
        shape,
        7,
        300,
        50,
      );
      expect(target.body).toEqual({ ...body, pageNum: 7, pageSize: 50 });
      expect(body.pageNum).toBe(1);
    },
  );
  it('overrides the NetEase UI page size with the adapter configuration', () => {
    const target = buildBrowserPageRequest(
      {
        url: 'https://hr.163.com/api/hr163/position/queryPage',
        headers: { accept: 'application/json' },
        body: { currentPage: 1, pageSize: 2 },
      },
      'netease-jobs',
      3,
      200,
      100,
    );

    expect(target).toMatchObject({
      method: 'POST',
      body: { currentPage: 3, pageSize: 100 },
    });
  });

  it('replays page one when the captured UI capacity differs from configured capacity', () => {
    const request = {
      sourceKey: 'netease.mixed',
      requestId: 'netease-page-size-regression',
      url: 'https://hr.163.com/job-list.html',
      allowedHosts: ['hr.163.com'],
      signal: new AbortController().signal,
      timeoutMs: 15_000,
      maximumPages: 1_000,
      maximumResponseBytes: 2 * 1024 * 1024,
      pageSize: 100,
      listEndpointPath: '/api/hr163/position/queryPage',
      responseShape: 'netease-jobs' as const,
    };

    expect(shouldReplayFirstPage(request, 2)).toBe(true);
    expect(shouldReplayFirstPage(request, 100)).toBe(false);
    expect(shouldReplayFirstPage({ ...request, categoryIds: ['01'] }, 100)).toBe(true);
  });
});

it('零间隔保留突发额度，正值不放宽官网原有的速率限制', () => {
  const policy = { requestsPerMinute: 6, burst: 3 };
  expect(officialRequestPolicy(policy, 0)).toEqual({ requestsPerMinute: 6, burst: 3 });
  expect(officialRequestPolicy(policy, 5000)).toEqual({ ...policy, minimumIntervalMs: 10000 });
});

it('变更独立间隔共用原来源预算，已有请求保留提交时的间隔', async ({ signal }) => {
  vi.useFakeTimers();
  try {
    const semaphore = new AsyncSemaphore(1);
    const policy = { requestsPerMinute: 60, burst: 3 };
    const send = (ms: number): Promise<number> =>
      semaphore.run(signal, () => Promise.resolve(Date.now()), {
        key: 'same',
        ...officialRequestPolicy(policy, ms),
      });
    const first = await send(0);
    const old = send(6000);
    const next = send(2500);
    await vi.advanceTimersByTimeAsync(8500);
    expect((await old) - first).toBe(6000);
    expect((await next) - first).toBe(8500);
  } finally {
    vi.useRealTimers();
  }
});

it('同渠道 HTTP 与浏览器翻页共享间隔，其他渠道可独立请求', async ({ signal }) => {
  vi.useFakeTimers();
  try {
    const semaphore = new AsyncSemaphore(1);
    const policy = officialRequestPolicy({ requestsPerMinute: 60, burst: 3 }, 30000);
    const sent: string[] = [];
    await semaphore.run(signal, () => Promise.resolve(sent.push('http')), { key: 'a', ...policy });
    const client = limitSourcePage(
      {
        snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
        collect: async (request) => {
          expect(request.minimumRequestIntervalMs).toBe(30000);
          await runBrowserRequest(request, signal, () => Promise.resolve(sent.push('page')));
          return { coverage: 'complete', pages: [] };
        },
      },
      semaphore,
      () => policy,
      [],
      30000,
    );
    const page = client.collect?.({
      sourceKey: 'portal',
      rateLimitKey: 'a',
      requestId: 'test',
      url: 'https://example.com/',
      allowedHosts: ['example.com'],
      signal,
      maximumPages: 1,
      maximumResponseBytes: 1024,
      timeoutMs: 1000,
      listEndpointPath: '/jobs',
      responseShape: 'ats-job-posts',
    });
    expect(semaphore.activeCount).toBe(0);
    await semaphore.run(signal, () => Promise.resolve(sent.push('other')), { key: 'b', ...policy });
    await vi.advanceTimersByTimeAsync(29999);
    expect(sent).toEqual(['http', 'other']);
    await vi.advanceTimersByTimeAsync(1);
    await page;
    expect(sent).toEqual(['http', 'other', 'page']);
  } finally {
    vi.useRealTimers();
  }
});
