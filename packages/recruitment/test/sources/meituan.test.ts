import { SourceError, type SourceHttpClient } from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it } from 'vitest';
import {
  createMeituanAdapter,
  meituanConfigSchema,
  meituanListResponseSchema,
  readListResponse,
  type BrowserListPage,
} from '../../src/sources/index.js';
import {
  checkSource,
  createContext,
  expectAccessBlocked,
  sampleClient,
  readSample,
} from './offline-http.js';

const config = meituanConfigSchema.parse({ pageSize: 2 });
const [listPage1, listPage2, detailResponse] = await Promise.all([
  readSample('meituan/list-page-1.json'),
  readSample('meituan/list-page-2.json'),
  readSample('meituan/detail.json'),
]);

function fixtureHttp(): SourceHttpClient {
  return sampleClient((request) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/getJobList')) {
      const body = JSON.parse(request.body ?? '{}') as { page?: { pageNo?: number } };
      const page = body.page?.pageNo;
      return page === 1 ? listPage1 : listPage2;
    }
    if (url.pathname.endsWith('/getJobDetail')) {
      return detailResponse;
    }
    throw new Error(`Unexpected fixture request: ${url.pathname}`);
  });
}

const context = createContext('meituan.social', config, fixtureHttp);

describe('Meituan source adapter contract', () => {
  const adapter = createMeituanAdapter();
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

  it('美团社招契约、详情链接和含实习字样的正式岗位', async () => {
    const { job, discovered, detail } = await checkSource(
      createMeituanAdapter,
      context(),
      ['4702437501', '4604300717', '3517164755'],
      { listPage1, listPage2, detailResponse },
      true,
    );
    const raw = meituanListResponseSchema.parse(listPage1).data.list[0];
    if (!raw || !detail) throw new Error('缺少美团样本');
    expect(job).toMatchObject({
      externalJobId: raw.jobUnionId,
      title: '大模型应用算法工程师（智能客服）',
      locations: ['北京市', '上海市'],
      publishedAt: 1787054202000,
      employmentType: '全职',
    });
    expect(job.detailUrl).toBe(
      `https://zhaopin.meituan.com/web/position/detail?jobShareType=1&jobUnionId=${raw.jobUnionId}`,
    );
    expect(job.applyUrl).toBe(
      `https://zhaopin.meituan.com/web/delivery-confirm?jobShareType=1&jobUnionId=${raw.jobUnionId}`,
    );

    const socialDetail = { ...detail, jobRequirement: '负责培养和指导实习生。' };
    const normalized = await adapter.normalize({ discovered, detail: socialDetail }, context());
    expect(normalized.job).toMatchObject({
      recruitmentCategory: 'social',
      employmentType: '全职',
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

  it('preserves access-blocked classification and health diagnostics', () =>
    expectAccessBlocked(adapter, context));
});
