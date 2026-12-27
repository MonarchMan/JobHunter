import * as timers from 'node:timers/promises';
import type { Page } from 'playwright';
import { describe, expect, it, vi, type Mock } from 'vitest';
import type {
  SourcePageCollectionPage,
  SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { collectEspressifJobs } from '../../src/sources/companies/espressif/browser.js';
import {
  parseJob,
  publicationDate,
  type EspressifPage,
} from '../../src/sources/companies/espressif/protocol.js';
import { offlineSources, samplePage } from './offline-http.js';

vi.mock('node:timers/promises', async (original) => ({
  ...(await original<typeof timers>()),
  setTimeout: vi.fn().mockResolvedValue(undefined),
}));

const { context, discover, normalized } = offlineSources(createFirstPartySourceComposition());
const path = '/zh-hans/join-us/job-search';
const origin = 'https://www.espressif.com';
const entry = origin + path + '?field_job_classification_tid%5B0%5D=2579';
const key = 'espressif.social';
const job = {
  title: 'RTL',
  share: '/job-detail/AbC123',
  kind: '社会招聘',
  family: '芯片设计',
  cities: ['中国上海'],
  date: '2024 年 02 月 29 日',
  description: '芯片逻辑设计及验证',
  apply: origin + path + '/job-apply/?classification=2579&emailto=jobs%40espressif.com&name=RTL',
};
const first: EspressifPage = {
  filters: [
    ['title', ''],
    ['field_job_classification_tid[]', '2579'],
  ],
  records: [job],
  total: 1,
  empty: false,
  current: null,
  next: null,
  last: null,
  challenge: false,
};
const request: SourcePageCollectionRequest = {
  sourceKey: key,
  requestId: 'fixture',
  signal: new AbortController().signal,
  url: entry,
  allowedHosts: ['www.espressif.com'],
  listEndpointPath: path,
  responseShape: 'espressif-jobs',
  pageSize: 15,
  maximumPages: 8,
  timeoutMs: 2000,
  maximumResponseBytes: 2048,
};

/** 模拟同一匿名页的连续导航，重复的 Vary 头不得影响状态分类。 */
function portal(
  states: EspressifPage[],
  statuses: number[] = [],
): { page: Page; goto: Mock<(address: string) => Promise<unknown>> } {
  let url = '';
  const goto = vi.fn((address: string) => {
    url = address;
    const status = statuses.shift() ?? 200;
    return Promise.resolve({
      status: () => status,
      headers: () => ({ vary: 'Cookie,Accept-Encoding\nOrigin', 'retry-after': '60' }),
      body: () => Promise.resolve(Buffer.from('fixture')),
    });
  });
  const page = {
    goto,
    url: () => url,
    title: () => Promise.resolve('我们需要确认您是人类'),
    evaluate: () => Promise.resolve(states.shift()),
    close: () => Promise.resolve(),
    isClosed: () => false,
  } as unknown as Page;
  return { page, goto };
}

describe('乐鑫列表直采（SEM-016）', () => {
  it('同名职位按分享短码区分大小写，重复项仅采集一次，保留独立投递地址', async () => {
    const second = { ...job, share: '/job-detail/aBc123' };
    const page = samplePage(() => [job, job, second]);
    const ctx = { ...context(key), page };
    const rows = await normalized(key, ctx);
    expect(rows.map((r) => r.externalJobId)).toEqual(['AbC123', 'aBc123']);
    expect(rows[0]).toMatchObject({
      detailUrl: origin + '/zh-hans/job-detail/AbC123',
      applyUrl: job.apply,
      publishedAt: Date.UTC(2024, 1, 28, 16),
      locations: ['中国上海'],
      description: job.description,
      recruitmentCategory: 'social',
    });
    expect((await discover(key, ctx)).complete.diagnostics).toMatchObject({
      duplicateIds: 1,
      absenceReliable: false,
    });
    expect(publicationDate('2025 年 02 月 29 日')).toBeNull();
  });

  it.each([
    ['intern', '日常实习', '2569', 'internship'],
    ['intern', '领跑者计划', '2571', 'internship'],
    ['campus', '校园招聘', '2575', 'campus'],
    ['campus', '星光计划', '2577', 'campus'],
  ])('按官网项目分流 %s / %s', async (channel, kind, code, category) => {
    const source = 'espressif.' + channel;
    const apply = job.apply.replace('2579', code) + '&type=school';
    const page = samplePage(() => [{ ...job, kind, apply }]);
    const [row] = await normalized(source, { ...context(source), page });
    expect(row?.recruitmentCategory).toBe(category);
    expect(row?.applyUrl).toBe(apply);
  });

  it.each([
    job.apply.replace('www.espressif.com', 'example.org'),
    job.apply.replace('2579', '2569'),
    job.apply.replace('RTL', 'SOC'),
    job.apply.replace('jobs%40espressif.com', 'jobs%40example.org'),
    job.apply + '&name=SOC',
    job.apply + '&token=x',
  ])('禁止投递地址越界、错配或携带凭据 %s', (apply) => {
    expect(() => parseJob({ ...job, apply }, 'social')).toThrow();
  });

  it('识别同一渠道内投递项目错配', () => {
    const apply = job.apply.replace('2579', '2571') + '&type=school';
    expect(() => parseJob({ ...job, kind: '日常实习', apply }, 'intern')).toThrow();
  });

  it('缺失短码不使用标题生成身份，不限制同页有效职位入库', async () => {
    const page = samplePage(() => [{ ...job, share: '/job-detail/abc?x=1' }, job]);
    const result = await discover(key, { ...context(key), page });
    expect(result.jobs.map((j) => j.externalJobId)).toEqual(['AbC123']);
    expect(result.complete.coverage).toBe('partial');
    expect(result.complete.diagnostics?.absenceReliable).toBe(false);
  });

  it('首页命中错误关键词时只重提一次完整条件，重置前的职位不进入结果', async () => {
    const wrong: EspressifPage = {
      ...first,
      filters: [
        ['title', '设计师'],
        ['field_job_classification_tid[]', '2569'],
      ],
      records: [{ ...job, share: '/job-detail/Other' }],
    };
    const { page, goto } = portal([wrong, first]);
    const result = await collectEspressifJobs(page, request, {});
    expect(goto.mock.calls.map(([url]) => url)).toEqual([entry, entry + '&title=']);
    expect(result.pages.map((p) => p.records)).toEqual([[job]]);
    expect(result.diagnostics?.recheckedPages).toEqual([1]);
    const again = portal([wrong, wrong]);
    await expect(collectEspressifJobs(again.page, request, {})).rejects.toMatchObject({
      category: 'parse_changed',
    });
    expect(again.goto).toHaveBeenCalledTimes(2);
  });

  it.each([
    [1000, 5000],
    [8000, 8000],
  ])('重提筛选取官网与用户间隔的较大值 %s', async (interval, expected) => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(10000);
    try {
      const { page } = portal([{ ...first, filters: [['title', '旧词']] }, first]);
      await collectEspressifJobs(page, { ...request, requestIntervalMs: interval }, {});
      const wait = vi.mocked(timers.setTimeout).mock.lastCall;
      expect(wait?.[0]).toBe(expected);
      expect(wait?.[2]?.signal).toBeInstanceOf(AbortSignal);
    } finally {
      now.mockRestore();
    }
  });

  it('仅导航决定终页，短页继续、总数变化不降级但禁止下架', async () => {
    const { page } = portal([
      { ...first, current: 1, next: entry + '&page=1' },
      { ...first, current: 2, total: 5, records: [{ ...job, share: '/job-detail/XyZ' }] },
    ]);
    const onPage = vi
      .fn<(page: SourcePageCollectionPage) => Promise<void>>()
      .mockResolvedValue(undefined);
    const result = await collectEspressifJobs(page, { ...request, onPage }, {});
    expect(onPage.mock.calls.map(([p]) => p.page)).toEqual([1, 2]);
    expect(result).toMatchObject({
      pages: [],
      coverage: 'complete',
      diagnostics: { absenceReliable: false, totalChanged: true },
    });
  });

  it('只有官网明确的空状态可以判空，空页不触发下架', async () => {
    const { page } = portal([{ ...first, records: [], total: 0, empty: true }]);
    await expect(collectEspressifJobs(page, request, {})).resolves.toMatchObject({
      coverage: 'complete',
      diagnostics: { absenceReliable: false },
    });
  });

  it('单页恰满时不因缺少分页器告警，保留未见职位', async () => {
    const records = Array.from({ length: 15 }, (_, i) => ({
      ...job,
      share: '/job-detail/Test' + String(i),
    }));
    const { page } = portal([{ ...first, records, total: 15 }]);
    await expect(collectEspressifJobs(page, request, {})).resolves.toMatchObject({
      coverage: 'complete',
      diagnostics: { absenceReliable: false },
    });
  });

  it('页数受限时上报部分覆盖，不把未请求的页面视为已同步', async () => {
    const { page } = portal([{ ...first, current: 1, next: entry + '&page=1' }]);
    const result = await collectEspressifJobs(page, { ...request, maximumPages: 1 }, {});
    expect(result).toMatchObject({
      coverage: 'partial',
      diagnostics: { reason: 'maximum_pages_reached', absenceReliable: false },
    });
  });

  it.each([
    { ...first, records: [], total: 0 },
    { ...first, current: 1, next: entry + '&page=2' },
    { ...first, current: 1, next: entry + '&page=1&title=RTL' },
    { ...first, current: 1, next: entry.replace('2579', '2575') + '&page=1' },
    { ...first, current: 1, last: entry + '&page=4' },
    { ...first, records: [{ ...job, kind: '日常实习' }] },
  ])('拒绝无证据的空列表、错误分页或跨渠道响应 %#', async (state) => {
    const { page } = portal([state]);
    await expect(collectEspressifJobs(page, request, {})).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });

  it.each([
    [405, 'access_blocked'],
    [429, 'rate_limited'],
    [200, 'access_blocked'],
  ] as const)('第二页遇到验证或限流就停止（HTTP %s）', async (status, category) => {
    const { page, goto } = portal(
      [
        { ...first, current: 1, next: entry + '&page=1' },
        { ...first, challenge: true },
      ],
      [200, status],
    );
    await expect(collectEspressifJobs(page, request, {})).rejects.toMatchObject({ category });
    expect(goto).toHaveBeenCalledTimes(2);
  });
});
