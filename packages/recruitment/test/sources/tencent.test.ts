import { readFile } from 'node:fs/promises';
import { parseId } from '@jobhunter/common/domain';
import {
  FetchSourceHttpClient,
  SourceError,
  collectDiscovery,
  defineSourceContractSuite,
  type DiscoverContext,
  type SourceHttpClient,
  type SourceHttpRequest,
  type SourceHttpResponse,
} from '@jobhunter/recruitment/source-contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  createTencentAdapter,
  tencentDetailResponseSchema,
  tencentListResponseSchema,
  type TencentConfig,
  type TencentDetail,
  type TencentListJob,
} from '../../src/sources/index.js';

const companyId = parseId('018f0000-0000-7000-8000-000000000101', 'Company');
const sourceId = parseId('018f0000-0000-7000-8000-000000000201', 'JobSource');
const config: TencentConfig = { language: 'zh-cn', pageSize: 2 };
let listPage1: unknown;
let listPage2: unknown;
let detailResponse: unknown;

/** 构造测试输入或执行断言的辅助逻辑。 */
async function fixture(name: string): Promise<unknown> {
  const text = await readFile(new URL(`./fixtures/tencent/${name}`, import.meta.url), 'utf8');
  return JSON.parse(text) as unknown;
}

beforeAll(async () => {
  [listPage1, listPage2, detailResponse] = await Promise.all([
    fixture('list-page-1.json'),
    fixture('list-page-2.json'),
    fixture('detail.json'),
  ]);
});

/** 构造测试输入或执行断言的辅助逻辑。 */
function response<T>(body: T, url: string): SourceHttpResponse<T> {
  return { status: 200, url, headers: new Headers({ 'content-type': 'application/json' }), body };
}

/** 构造测试输入或执行断言的辅助逻辑。 */
function fixtureHttp(overrides: { readonly secondPage?: unknown } = {}): SourceHttpClient {
  return {
    request<TBody>(request: SourceHttpRequest): Promise<SourceHttpResponse<TBody>> {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/Query')) {
        const page = url.searchParams.get('pageIndex');
        const body = page === '1' ? listPage1 : (overrides.secondPage ?? listPage2);
        return Promise.resolve(response(body as TBody, request.url));
      }
      if (url.pathname.endsWith('/ByPostId')) {
        return Promise.resolve(response(detailResponse as TBody, request.url));
      }
      return Promise.reject(new Error(`Unexpected fixture request: ${url.pathname}`));
    },
  };
}

/** 构造测试输入或执行断言的辅助逻辑。 */
function context(http: SourceHttpClient = fixtureHttp()): DiscoverContext<TencentConfig> {
  return {
    sourceId,
    companyId,
    requestId: 'tencent-fixture',
    config,
    signal: new AbortController().signal,
    timeoutMs: 1_000,
    http,
    cursor: null,
  };
}

describe('Tencent source adapter contract', () => {
  const adapter = createTencentAdapter();
  const firstRaw = (): TencentListJob | undefined =>
    tencentListResponseSchema.parse(listPage1).Data.Posts[0];
  const detail = (): TencentDetail => tencentDetailResponseSchema.parse(detailResponse).Data;

  it('loads valid checked-in fixtures', () => {
    expect(firstRaw()?.PostId).toBe('2046558434547101696');
    expect(detail().Requirement).toContain('RAG');
  });

  it('passes the common source contract', async () => {
    const raw = firstRaw();
    expect(raw).toBeDefined();
    if (!raw) return;
    const cases = defineSourceContractSuite(createTencentAdapter, {
      context: context(),
      expectedExternalJobIds: ['2046558434547101696', '2046558482223759360', '2046558500000000000'],
      expectedCoverage: 'complete',
      normalizationCases: [
        {
          discovered: {
            externalJobId: raw.PostId,
            sourceUrl: `https://careers.tencent.com/jobdesc.html?postId=${raw.PostId}`,
            raw,
          },
          detail: detail(),
        },
      ],
      fixtureText: JSON.stringify({ listPage1, listPage2, detailResponse }),
    });
    for (const contractCase of cases) await contractCase.run();
  });

  it('只有详情 500 + E1005 且官网复查能证实下架时才返回职位关闭证据', async () => {
    const listed = firstRaw();
    if (!listed) throw new Error('Missing Tencent fixture');
    const raw = { ...listed, RecruitPostName: '小游戏-AI审核' };
    const job = { externalJobId: raw.PostId, sourceUrl: raw.PostURL, raw };
    const other = { ...raw, PostId: '123', RecruitPostName: '小游戏-研发' };
    for (const [data, count, posts, closed] of [
      ['E1005', 1, [other], true],
      ['E1005', 1, [{ ...raw, IsValid: false }], true],
      ['E1005', 1, [raw], false],
      ['E1005', 2, [other], false],
      ['E1005', 0, [], false],
      ['E1005', 2, [other, other], false],
      ['E1006', 1, [other], false],
    ] as const) {
      const requests: string[] = [];
      const http = new FetchSourceHttpClient({
        fetchImplementation: (input) => {
          const url = new URL(input instanceof Request ? input.url : input);
          requests.push(url.searchParams.get('keyword') ?? 'detail');
          return Promise.resolve(
            url.pathname.endsWith('/ByPostId')
              ? Response.json({ Code: 500, Data: data }, { status: 500 })
              : Response.json({ Code: 200, Data: { Count: count, Posts: posts } }),
          );
        },
      });
      await expect(adapter.fetchDetail?.(job, context(http))).rejects.toMatchObject(
        closed
          ? { category: 'not_found', closedJobId: raw.PostId }
          : { category: 'temporary', closedJobId: null },
      );
      expect(requests).toEqual(data === 'E1005' ? ['detail', '小游戏'] : ['detail']);
    }
  });

  it('fetches a matching detail and builds official stable URLs', async () => {
    const raw = firstRaw();
    expect(raw).toBeDefined();
    if (!raw) return;
    const discovered = {
      externalJobId: raw.PostId,
      sourceUrl: `https://careers.tencent.com/jobdesc.html?postId=${raw.PostId}`,
      raw,
    };
    const fetched = await adapter.fetchDetail?.(discovered, context());
    const normalized = await adapter.normalize(
      { discovered, detail: fetched ?? null },
      { sourceId, companyId, config },
    );
    expect(normalized.job).toMatchObject({
      externalJobId: raw.PostId,
      title: 'AIGC 算法工程师',
      locations: ['深圳'],
      publishedAt: Date.UTC(2026, 7, 19),
    });
    expect(normalized.job.detailUrl).toBe(
      `https://careers.tencent.com/jobdesc.html?postId=${raw.PostId}`,
    );
    expect(normalized.job.applyUrl).toContain('https://careers.tencent.com/resume.html?');
  });

  it('keeps social jobs social when requirements mention interns', async () => {
    const raw = firstRaw();
    expect(raw).toBeDefined();
    if (!raw) return;
    const socialRaw = { ...raw, Responsibility: `${raw.Responsibility}\n指导实习生。` };
    const normalized = await adapter.normalize(
      {
        discovered: {
          externalJobId: socialRaw.PostId,
          sourceUrl: `https://careers.tencent.com/jobdesc.html?postId=${socialRaw.PostId}`,
          raw: socialRaw,
        },
        detail: detail(),
      },
      { sourceId, companyId, config },
    );
    expect(normalized.job).toMatchObject({
      recruitmentCategory: 'social',
      employmentType: '全职',
    });
  });

  it('accepts an actual terminal page when the reference total is too high', async () => {
    const emptySecond = { Code: 200, Data: { Count: 3, Posts: [] } };
    const discovery = await collectDiscovery(
      adapter.discover(context(fixtureHttp({ secondPage: emptySecond }))),
    );
    expect(discovery.completion).toMatchObject({
      coverage: 'complete',
      discoveredCount: 2,
      diagnostics: { absenceReliable: false },
    });
  });

  it('列表只校验身份，已知职位正文异常留给逐条规范化处理', async () => {
    const secondPage = {
      Code: 200,
      Data: { Count: 3, Posts: [{ PostId: '123', Responsibility: null }] },
    };
    const ctx = context(fixtureHttp({ secondPage }));
    const jobs = [];
    for await (const event of adapter.discover(ctx)) if (event.type === 'job') jobs.push(event.job);
    expect(jobs).toHaveLength(3);
    const bad = jobs.at(-1);
    if (!bad) throw new Error('Missing Tencent fixture job.');
    expect(bad.externalJobId).toBe('123');
    await expect(adapter.normalize({ discovered: bad, detail: null }, ctx)).rejects.toMatchObject({
      category: 'parse_changed',
    });
    const missingId = { Code: 200, Data: { Count: 3, Posts: [null] } };
    const result = await collectDiscovery(
      adapter.discover(context(fixtureHttp({ secondPage: missingId }))),
    );
    expect(result.completion).toMatchObject({
      coverage: 'partial',
      discoveredCount: 2,
      diagnostics: { reason: 'missing_job_identity', absenceReliable: false },
    });
  });

  it('counts duplicate posts once even when the unique count matches the reference total', async () => {
    const raw = firstRaw();
    if (!raw) throw new Error('Missing Tencent fixture.');
    const secondPage = { Code: 200, Data: { Count: 2, Posts: [raw] } };
    const discovery = await collectDiscovery(
      adapter.discover(context(fixtureHttp({ secondPage }))),
    );
    expect(discovery.completion).toMatchObject({
      coverage: 'complete',
      discoveredCount: 2,
      diagnostics: { reason: null, duplicateIds: 1, absenceReliable: false },
    });
  });

  it('preserves access-blocked classification and health diagnostics', async () => {
    const blockedHttp: SourceHttpClient = {
      request: () => Promise.reject(new SourceError('access_blocked', 'Fixture challenge.')),
    };
    await expect(collectDiscovery(adapter.discover(context(blockedHttp)))).rejects.toMatchObject({
      category: 'access_blocked',
    });
    await expect(adapter.healthCheck(context(blockedHttp))).resolves.toMatchObject({
      status: 'unhealthy',
      errorCategory: 'access_blocked',
    });
  });
});
