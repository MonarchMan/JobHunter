import { readFile } from 'node:fs/promises';
import { parseId } from '@jobhunter/common/domain';
import {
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
  createMeituanAdapter,
  createMeituanInternAdapter,
  meituanConfigSchema,
  meituanDetailResponseSchema,
  meituanListResponseSchema,
  readListResponse,
  type BrowserListPage,
  type MeituanConfig,
  type MeituanDetail,
} from '../../src/sources/index.js';

const companyId = parseId('018f0000-0000-7000-8000-000000000106', 'Company');
const sourceId = parseId('018f0000-0000-7000-8000-000000000206', 'JobSource');
const config = meituanConfigSchema.parse({ pageSize: 2 });
let listPage1: unknown;
let listPage2: unknown;
let detailResponse: unknown;

/** 构造测试输入或执行断言的辅助逻辑。 */
async function fixture(name: string): Promise<unknown> {
  const text = await readFile(new URL(`./fixtures/meituan/${name}`, import.meta.url), 'utf8');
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
      if (url.pathname.endsWith('/getJobList')) {
        const body = JSON.parse(request.body ?? '{}') as { page?: { pageNo?: number } };
        const page = body.page?.pageNo;
        const fixtureBody = page === 1 ? listPage1 : (overrides.secondPage ?? listPage2);
        return Promise.resolve(response(fixtureBody as TBody, request.url));
      }
      if (url.pathname.endsWith('/getJobDetail')) {
        return Promise.resolve(response(detailResponse as TBody, request.url));
      }
      return Promise.reject(new Error(`Unexpected fixture request: ${url.pathname}`));
    },
  };
}

/** 构造测试输入或执行断言的辅助逻辑。 */
function context(http: SourceHttpClient = fixtureHttp()): DiscoverContext<MeituanConfig> {
  return {
    sourceId,
    companyId,
    requestId: 'meituan-fixture',
    config,
    signal: new AbortController().signal,
    timeoutMs: 1_000,
    http,
    cursor: null,
  };
}

describe('Meituan source adapter contract', () => {
  const adapter = createMeituanAdapter();
  const firstRaw = ():
    ReturnType<typeof meituanListResponseSchema.parse>['data']['list'][number] | undefined =>
    meituanListResponseSchema.parse(listPage1).data.list[0];
  const detail = (): MeituanDetail => meituanDetailResponseSchema.parse(detailResponse).data;

  it('loads valid checked-in fixtures', () => {
    expect(firstRaw()?.jobUnionId).toBe('4702437501');
    expect(detail().jobRequirement).toContain('人工智能');
  });

  it('normalizes official null city and department arrays to empty collections', () => {
    const response = structuredClone(listPage1) as {
      readonly data: { readonly list: Record<string, unknown>[] };
    };
    response.data.list.forEach((job) => {
      job.cityList = null;
      job.department = null;
    });
    const parsed = meituanListResponseSchema.parse(response);
    expect(parsed.data.list.every((job) => job.cityList.length === 0)).toBe(true);
    expect(parsed.data.list.every((job) => job.department.length === 0)).toBe(true);
  });

  it('passes the common source contract', async () => {
    const raw = firstRaw();
    expect(raw).toBeDefined();
    if (!raw) return;
    const cases = defineSourceContractSuite(createMeituanAdapter, {
      context: context(),
      expectedExternalJobIds: ['4702437501', '4604300717', '3517164755'],
      expectedCoverage: 'complete',
      normalizationCases: [
        {
          discovered: {
            externalJobId: raw.jobUnionId,
            sourceUrl: `https://zhaopin.meituan.com/web/position/detail?jobShareType=1&jobUnionId=${raw.jobUnionId}`,
            raw,
          },
          detail: detail(),
        },
      ],
      fixtureText: JSON.stringify({ listPage1, listPage2, detailResponse }),
    });
    for (const contractCase of cases) await contractCase.run();
  });

  it('fetches matching detail and builds official stable URLs', async () => {
    const raw = firstRaw();
    expect(raw).toBeDefined();
    if (!raw) return;
    const discovered = {
      externalJobId: raw.jobUnionId,
      sourceUrl: `https://zhaopin.meituan.com/web/position/detail?jobShareType=1&jobUnionId=${raw.jobUnionId}`,
      raw,
    };
    const fetched = await adapter.fetchDetail?.(discovered, context());
    const normalized = await adapter.normalize(
      { discovered, detail: fetched ?? null },
      { sourceId, companyId, config },
    );
    expect(normalized.job).toMatchObject({
      externalJobId: raw.jobUnionId,
      title: '大模型应用算法工程师（智能客服）',
      locations: ['北京市', '上海市'],
      publishedAt: 1787054202000,
      employmentType: '全职',
    });
    expect(normalized.job.detailUrl).toBe(
      `https://zhaopin.meituan.com/web/position/detail?jobShareType=1&jobUnionId=${raw.jobUnionId}`,
    );
    expect(normalized.job.applyUrl).toBe(
      `https://zhaopin.meituan.com/web/delivery-confirm?jobShareType=1&jobUnionId=${raw.jobUnionId}`,
    );
  });

  it('keeps social jobs social when their description mentions interns', async () => {
    const raw = firstRaw();
    expect(raw).toBeDefined();
    if (!raw) return;
    const socialDetail = { ...detail(), jobRequirement: '负责培养和指导实习生。' };
    const normalized = await adapter.normalize(
      {
        discovered: {
          externalJobId: raw.jobUnionId,
          sourceUrl: `https://zhaopin.meituan.com/web/position/detail?jobShareType=1&jobUnionId=${raw.jobUnionId}`,
          raw,
        },
        detail: socialDetail,
      },
      { sourceId, companyId, config },
    );
    expect(normalized.job).toMatchObject({
      recruitmentCategory: 'social',
      employmentType: '全职',
    });
  });

  it('accepts an actual terminal page when the reference total is too high', async () => {
    const emptySecond = {
      data: { list: [], page: { pageNo: 2, pageSize: 2, totalPage: 2, totalCount: 3 } },
      status: 1,
      message: '成功',
    };
    const discovery = await collectDiscovery(
      adapter.discover(context(fixtureHttp({ secondPage: emptySecond }))),
    );
    expect(discovery.completion).toMatchObject({
      coverage: 'complete',
      discoveredCount: 2,
      diagnostics: { absenceReliable: false },
    });
  });

  it('美团实习仅在官网确认越过满页末尾时将 null 列表视为空页', () => {
    const request = {
      sourceKey: 'meituan.intern',
      requestId: 'meituan-boundary',
      url: 'https://zhaopin.meituan.com/web/campus',
      allowedHosts: ['zhaopin.meituan.com'],
      listEndpointPath: '/api/official/job/getJobList',
      responseShape: 'meituan-jobs' as const,
      signal: new AbortController().signal,
      timeoutMs: 1000,
      maximumPages: 1000,
      maximumResponseBytes: 1024,
    };
    const read = (pageNo: number, status = 1): BrowserListPage => {
      const page = { pageNo, pageSize: 10 };
      return readListResponse(
        {
          url: new URL(request.listEndpointPath, request.url).href,
          status: 200,
          requestBody: { page },
          body: { status, data: { page: { ...page, totalPage: 35, totalCount: 350 }, list: null } },
        },
        request,
        pageNo,
        (pageNo - 1) * page.pageSize,
      );
    };
    expect(read(36)).toMatchObject({ items: [], total: 350 });
    expect(() => read(35)).toThrow(SourceError);
    expect(() => read(36, 0)).toThrow(SourceError);
  });

  it('deduplicates repeated internship records without degrading a fully fetched list', async () => {
    const parsed = meituanListResponseSchema.parse(listPage1);
    const first = parsed.data.list[0];
    const second = parsed.data.list[1];
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (!first || !second) return;
    const discovery = await collectDiscovery(
      createMeituanInternAdapter().discover({
        ...context(),
        page: {
          snapshot: () => Promise.reject(new Error('Unexpected snapshot request.')),
          collect: (request) => {
            expect(request.pageSize).toBe(config.pageSize);
            return Promise.resolve({
              coverage: 'complete' as const,
              pages: [
                {
                  page: 1,
                  url: 'https://zhaopin.meituan.com/web/campus',
                  records: [first, second],
                  total: 3,
                  capturedAt: 1,
                },
                {
                  page: 2,
                  url: 'https://zhaopin.meituan.com/web/campus',
                  records: [second],
                  total: 3,
                  capturedAt: 2,
                },
              ],
              diagnostics: {
                reason: null,
                retryable: false,
                expectedCount: 3,
                discoveredCount: 2,
                expectedPages: 2,
                fetchedPages: 2,
                duplicateIds: 1,
                totalChanged: false,
              },
            });
          },
        },
      }),
    );
    expect(discovery.ids).toHaveLength(2);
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
