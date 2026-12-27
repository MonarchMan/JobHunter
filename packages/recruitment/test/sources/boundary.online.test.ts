import { expect, it } from 'vitest';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import {
  jdCampusListResponseSchema,
  jdListResponseSchema,
  xiaohongshuListResponseSchema,
} from '../../src/sources/index.js';
import { onlineContext } from './online-discovery.js';
import { readDiscovery } from './offline-http.js';

const online = process.env.JOBHUNTER_ONLINE_SOURCES === '1';
const selected = new Set(
  (process.env.JOBHUNTER_ONLINE_SOURCE ?? '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean),
);

/** 总开关和来源名单同时命中才可创建在线请求，名称保留完整渠道用于 -t。 */
function boundary(slug: string, run: () => Promise<void>, budgetMs = 60_000): void {
  it.skipIf(!online || !selected.has(slug))(slug + ' 官网首尾页', run, budgetMs + 10_000);
}

for (const [key, pageSize, category] of [
  ['netease.campus.internet', 50, 'campus'],
  ['netease.campus.games', 50, 'campus'],
  ['netease.campus.leihuo', 50, 'campus'],
  ['qihoo360.intern', 50, 'internship'],
  ['qihoo360.campus', 20, 'campus'],
  ['pinduoduo.campus', 10, 'campus'],
  ['huawei.social', 2, 'social'],
] as const) {
  const budgetMs = key === 'pinduoduo.campus' ? 30_000 : 60_000;
  boundary(
    key.replaceAll('.', '-'),
    async () => {
      const { adapter, config } = createFirstPartySourceComposition().registry.resolve(key, {
        pageSize,
      });
      const ctx = onlineContext(key, config, budgetMs);
      const { jobs, complete } = await readDiscovery(adapter, ctx);
      expect(complete.coverage).toBe('complete');
      if (key === 'huawei.social') {
        expect(complete.pages).toBeGreaterThanOrEqual(2);
        expect(jobs.length).toBeGreaterThan(2);
      } else {
        expect(complete.pages).toBe(2);
        if (!key.startsWith('qihoo360.')) expect(jobs.length).toBeGreaterThan(0);
      }
      expect(new Set(jobs.map((job) => job.externalJobId)).size).toBe(jobs.length);
      for (const discovered of jobs) {
        const { job } = await adapter.normalize({ discovered, detail: null }, ctx);
        expect(job.recruitmentCategory).toBe(category);
        if (key === 'huawei.social' || key.startsWith('netease.'))
          expect(job.description.length).toBeGreaterThan(0);
      }
    },
    budgetMs,
  );
}

/** 直接读取首末两页的门户共用正式来源身份、超时和正文校验。 */
function portal(
  key: string,
  sourceUrl: string,
  config: Record<string, unknown>,
  budgetMs = 60_000,
  timeoutMs = 20_000,
): {
  ctx: ReturnType<typeof onlineContext>;
  post: (endpoint: string, page: number, body: unknown) => Promise<unknown>;
  check: <T>(
    rows: readonly T[],
    id: (row: T) => string,
    category: 'social' | 'campus',
  ) => Promise<void>;
} {
  const { adapter, config: parsed } = createFirstPartySourceComposition().registry.resolve(
    key,
    config,
  );
  const ctx = onlineContext(key, parsed, budgetMs, timeoutMs);
  const { host, origin } = new URL(sourceUrl);
  const post = async (endpoint: string, page: number, body: unknown): Promise<unknown> => {
    const result = await ctx.http.request({
      sourceKey: key,
      requestId: ctx.requestId + '-' + String(page),
      url: endpoint,
      allowedHosts: [host],
      signal: ctx.signal,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        referer: sourceUrl,
        origin,
        ...(key === 'jd.campus' ? { 'x-requested-with': 'XMLHttpRequest' } : {}),
      },
      body: JSON.stringify(body),
      responseType: 'json',
      timeoutMs,
    });
    return result.body;
  };
  async function check<T>(
    rows: readonly T[],
    id: (row: T) => string,
    category: 'social' | 'campus',
  ): Promise<void> {
    expect(new Set(rows.map(id)).size).toBe(rows.length);
    for (const raw of rows) {
      const externalJobId = id(raw);
      const { job } = await adapter.normalize(
        { discovered: { externalJobId, sourceUrl, raw }, detail: null },
        ctx,
      );
      expect(job).toMatchObject({ externalJobId, recruitmentCategory: category });
      expect(job.description.length).toBeGreaterThan(0);
    }
  }
  return { ctx, post, check };
}

const pageSize = 100;
boundary('jd-campus', async () => {
  const entryUrl = 'https://campus.jd.com/#/jobs';
  const endpoint = 'https://campus.jd.com/api/wx/position/page?type=present';
  const planIdList = ['47', '56', '57', '58'];

  const { post, check } = portal('jd.campus', entryUrl, { pageSize, planIdList });
  const requestPage = async (
    pageIndex: number,
  ): Promise<ReturnType<typeof jdCampusListResponseSchema.parse>['body']> =>
    jdCampusListResponseSchema.parse(
      await post(endpoint, pageIndex, {
        pageSize,
        pageIndex,
        parameter: {
          positionName: '',
          planIdList,
          jobDirectionCodeList: [],
          workCityCodeList: [],
          positionDeptList: [],
        },
      }),
    ).body;
  const first = await requestPage(0);
  expect(first.totalNumber).toBeGreaterThan(0);
  const lastPageIndex = Math.max(0, Math.ceil(first.totalNumber / pageSize) - 1);
  const last = lastPageIndex === 0 ? first : await requestPage(lastPageIndex);
  expect(last.totalNumber).toBe(first.totalNumber);
  expect(last.items).toHaveLength(first.totalNumber - lastPageIndex * pageSize);
  const jobs = lastPageIndex === 0 ? first.items : [...first.items, ...last.items];
  expect(jobs.every((job) => job.planId && planIdList.includes(String(job.planId)))).toBe(true);

  await check(jobs, (row) => String(row.publishId), 'campus');
});

boundary('xiaohongshu-social', async () => {
  const entryUrl = 'https://job.xiaohongshu.com/social/position';
  const endpoint = 'https://job.xiaohongshu.com/websiterecruit/position/pageQueryPosition';

  const { post, check } = portal('xiaohongshu.social', entryUrl, { pageSize });
  const requestPage = async (
    pageNum: number,
  ): Promise<ReturnType<typeof xiaohongshuListResponseSchema.parse>['data']> =>
    xiaohongshuListResponseSchema.parse(
      await post(endpoint, pageNum, { recruitType: 'social', positionName: '', pageNum, pageSize }),
    ).data;
  const first = await requestPage(1);
  expect(first.total).toBeGreaterThan(0);
  expect(first.list).toHaveLength(pageSize);
  const last = first.totalPage === 1 ? first : await requestPage(first.totalPage);
  expect(last.total).toBe(first.total);
  expect(last.list).toHaveLength(first.total - (first.totalPage - 1) * pageSize);
  const jobs = first.totalPage === 1 ? first.list : [...first.list, ...last.list];

  await check(jobs, (row) => String(row.positionId), 'social');
});

boundary(
  'jd-social',
  async () => {
    const entryUrl = 'https://zhaopin.jd.com/web/job/job_info_list/3';
    const headers = {
      'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
      referer: entryUrl,
    };

    const { ctx, check } = portal('jd.social', entryUrl, { pageSize }, 120_000, 30_000);
    async function post(action: string, page?: number): Promise<string> {
      const params = new URLSearchParams({
        workCityJson: '[]',
        jobTypeJson: '[]',
        jobSearch: '',
        depTypeJson: '[]',
      });
      if (page !== undefined) {
        params.set('pageIndex', String(page));
        params.set('pageSize', String(pageSize));
      }
      const { body } = await ctx.http.request<string>({
        sourceKey: 'jd.social',
        requestId: ctx.requestId + '-' + String(page ?? 'count'),
        url: 'https://zhaopin.jd.com/web/job/' + action,
        allowedHosts: ['zhaopin.jd.com'],
        signal: ctx.signal,
        method: 'POST',
        headers,
        body: params.toString(),
        responseType: 'text',
        timeoutMs: ctx.timeoutMs,
      });
      return body;
    }
    const total = Number((await post('job_count')).trim());
    expect(Number.isSafeInteger(total)).toBe(true);
    expect(total).toBeGreaterThan(0);
    const lastPage = Math.ceil(total / pageSize);
    const pages = await Promise.all(
      [1, lastPage].map(async (page) =>
        jdListResponseSchema.parse(JSON.parse(await post('job_list', page)) as unknown),
      ),
    );
    expect(pages[0]).toHaveLength(pageSize);
    expect(pages[1]?.length).toBe(total - (lastPage - 1) * pageSize);
    await check(pages.flat(), (row) => String(row.requirementId), 'social');
  },
  120_000,
);
