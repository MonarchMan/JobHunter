import { describe, expect, it, vi } from 'vitest';
import type { Page } from 'playwright';
import { parseId } from '@jobhunter/common/domain';
import type {
  DiscoveryEvent,
  DiscoveredJob,
  DiscoverContext,
  SourceHttpRequest,
  SourceHttpResponse,
  SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { smartManufacturingIndustryPackage } from '../../src/sources/catalog/industries/smart-manufacturing.js';
import { collectDjiPages } from '../../src/sources/companies/dji/browser.js';
import { djiSites, parseDjiPage } from '../../src/sources/companies/dji/protocol.js';
import { manufacturingFixtures as f } from '../fixtures/smart-manufacturing.js';

// 本文件的合成响应覆盖最初两批企业。新门户使用各自的协议样本，行业目录另作整体断言。
const original = [
  'dji',
  'inovance',
  'hikrobot',
  'estun',
  'lead',
  'unitree',
  'insta360',
  'roborock',
];
const runtime = createFirstPartySourceComposition([
  {
    ...smartManufacturingIndustryPackage,
    companies: smartManufacturingIndustryPackage.companies.filter((m) => original.includes(m.key)),
  },
]);

/** 使用实际注册的适配器与合成响应，不访问官网或用户数据库。 */
function context(
  key: string,
  reply: (request: SourceHttpRequest) => unknown,
): DiscoverContext<unknown> {
  return {
    companyId: parseId('018f0000-0000-7000-8000-000000000127', 'Company'),
    sourceId: parseId('018f0000-0000-7000-8000-000000000401', 'JobSource'),
    requestId: 'manufacturing-fixture',
    signal: new AbortController().signal,
    timeoutMs: 1000,
    cursor: null,
    config: runtime.registry.resolve(key, {}).config,
    http: {
      request: <T>(request: SourceHttpRequest) =>
        Promise.resolve({
          status: 200,
          url: request.url,
          headers: new Headers(),
          body: reply(request),
        } as SourceHttpResponse<T>),
    },
  };
}

/** 完整消费发现事件，让重复页和空页边界参与断言。 */
async function discover(
  key: string,
  ctx: DiscoverContext<unknown>,
): Promise<{
  jobs: DiscoveredJob[];
  complete: Extract<DiscoveryEvent, { type: 'complete' }> | undefined;
}> {
  const jobs: DiscoveredJob[] = [];
  let complete: Extract<DiscoveryEvent, { type: 'complete' }> | undefined;
  for await (const event of runtime.registry.resolve(key, {}).adapter.discover(ctx)) {
    if (event.type === 'job') jobs.push(event.job);
    if (event.type === 'complete') complete = event;
  }
  return { jobs, complete };
}

/** 海康两个系统具有相同的公开成功 envelope。 */
function hik(data: unknown): { status: number; success: boolean; data: unknown } {
  return { status: 200, success: true, data };
}

/** 影石两个门户均返回实习与正式职位，合成样本使用相同标题，避免以名称猜测性质。 */
function insta360Page(portal: 'campus' | 'social'): NonNullable<DiscoverContext<unknown>['page']> {
  const root = `https://arashivision.jobs.feishu.cn/${portal}/position`;
  const types =
    portal === 'campus'
      ? [
          { id: '202', name: '实习', parent: { id: '2', name: '校招' } },
          { id: '201', name: '正式', parent: { id: '2', name: '校招' } },
        ]
      : [
          { id: '301', name: '实习', parent: { id: '1', name: '社招' } },
          { id: '101', name: '全职', parent: { id: '1', name: '社招' } },
        ];
  return {
    snapshot: () => Promise.reject(new Error('不应读取网页快照')),
    collect(request) {
      expect(request.url).toBe(root + '/list');
      expect(request.responseShape).toBe('ats-job-posts');
      const records = types.map((type) => ({
        ...f.insta360,
        id: '900' + type.id,
        recruit_type: type,
        detailUrl: `${root}/900${type.id}/detail`,
      }));
      return Promise.resolve({
        coverage: 'complete',
        pages: [{ page: 1, url: request.url, records, total: records.length, capturedAt: 1 }],
      });
    },
  };
}

describe('smart manufacturing public source contracts (MFG-001..007, CEH-001..003)', () => {
  it('registers eight companies and preserves full bodies, verified categories and company-scoped details', async () => {
    expect(runtime.catalog).toHaveLength(24);
    expect(runtime.registry.keys()).toHaveLength(27);
    expect(new Set(runtime.catalog.map((entry) => entry.company.slug))).toEqual(new Set(original));
    expect(
      runtime.catalog
        .filter((entry) => !entry.channel.enabledByDefault)
        .map((entry) => entry.channel.slug),
    ).toEqual([]);
    for (const key of runtime.registry.keys()) {
      const adapter = runtime.registry.resolve(key, {}).adapter;
      expect(adapter.metadata.defaultRateLimit).toEqual({ requestsPerMinute: 60, burst: 1 });
      const channel = key.split('.')[1];
      if (!channel) throw new Error(`缺少渠道标识：${key}`);
      const expected = channel === 'intern' ? 'internship' : channel;
      let ctx = context(key, (request) => {
        if (/^(estun|lead|roborock)\./.test(key) || key.endsWith('.beisen')) {
          const categoryId = channel === 'intern' ? '3' : channel === 'campus' ? '2' : '1';
          expect(request.sourceKey).toBe(key);
          expect(new URL(request.url).hostname).toBe(adapter.metadata.officialHosts[0]);
          expect(JSON.parse(request.body ?? '{}')).toMatchObject({
            PageIndex: 0,
            Category: [categoryId],
          });
          return { Code: 200, Count: 1, Data: [{ ...f.beisen, CategoryId: categoryId }] };
        }
        if (key.startsWith('inovance.')) {
          const type = channel === 'intern' ? '5' : channel === 'campus' ? '1' : '2';
          expect(JSON.parse(request.body ?? '{}')).toMatchObject({
            pageNum: 1,
            pageSize: 100,
            recruitTypes: [Number(type)],
          });
          return { code: 200, data: { total: 1, records: [{ ...f.inovance, recruitType: type }] } };
        }
        if (key === 'unitree.social') {
          expect(new URL(request.url).searchParams.get('perPage')).toBe('100');
          return { code: 100, data: { count: 1, items: [f.unitree] } };
        }
        if (key === 'hikrobot.social' || key === 'hikrobot.intern.social') {
          if (request.method === 'POST') {
            expect(JSON.parse(request.body ?? '{}')).toMatchObject({
              companyId: '581c0c7064c04f2cb02aae8ede1881d1',
              pageSize: 100,
              recruitType: channel === 'intern' ? '3' : '1',
            });
            return hik({
              pageNum: 1,
              pageSize: 100,
              hasNextPage: false,
              isLastPage: true,
              total: 1,
              list: [{ postSecureId: f.hikSocial.adIdStr }],
            });
          }
          return hik({ ad: f.hikSocial });
        }
        const row = {
          ...f.hikCampus,
          jobNature: channel === 'intern' ? '校招实习生' : '校招应届生',
        };
        if (request.method === 'POST') {
          expect(request.headers?.['content-type']).toContain('charset=UTF-8');
          expect(new URLSearchParams(request.body).get('adNeedDept')).toBe('海康机器人');
          return hik({ total: 1, list: [row] });
        }
        if (request.url.includes('findAdDeptsByPosition'))
          return hik([{ needDeptName: '海康机器人' }]);
        return hik({ ...row, adNeedDept: undefined });
      });
      if (key.startsWith('insta360.')) {
        const portal = key.endsWith('.social') ? 'social' : 'campus';
        ctx = { ...ctx, page: insta360Page(portal) };
      }
      if (key.startsWith('dji.'))
        ctx = {
          ...ctx,
          page: {
            snapshot: () => {
              throw new Error('Unused');
            },
            collect: (request) => {
              expect(request.responseShape).toBe('dji-moka');
              return Promise.resolve({
                coverage: 'complete',
                pages: [{ page: 1, url: request.url, records: [f.dji], total: 1, capturedAt: 1 }],
              });
            },
          },
        };
      const { jobs, complete } = await discover(key, ctx);
      expect(complete?.coverage, key).toBe('complete');
      expect(jobs, key).toHaveLength(1);
      const job = jobs[0];
      if (!job) throw new Error('Missing synthesized job');
      const detail = adapter.fetchDetail ? await adapter.fetchDetail(job, ctx) : null;
      const normalized = await adapter.normalize({ discovered: job, detail }, ctx);
      expect(normalized.job.description, key).toContain('合成研发职责');
      expect(normalized.job.description, key).toContain('任职要求');
      expect(normalized.job.recruitmentCategory, key).toBe(expected);
      expect(normalized.job.detailUrl).toMatch(/^https:\/\//);
      if (key.startsWith('insta360.')) {
        const expectedJobs: Record<string, [string, string]> = {
          'insta360.intern': ['campus', '900202'],
          'insta360.intern.social': ['social', '900301'],
          'insta360.campus': ['campus', '900201'],
          'insta360.social': ['social', '900101'],
        };
        const row = expectedJobs[key];
        if (!row) throw new Error(`缺少影石门户预期值：${key}`);
        const [portal, id] = row;
        expect(normalized.job.externalJobId).toBe(id);
        expect(normalized.job.detailUrl).toBe(
          `https://arashivision.jobs.feishu.cn/${portal}/position/${id}/detail`,
        );
        expect(normalized.job.locations).toEqual(['南京', '深圳']);
        expect(complete?.discoveredCount).toBe(1);
        expect(adapter.categoryId).toBeUndefined();
      }
      if (key.startsWith('roborock.')) {
        expect(normalized.job.detailUrl).toBe(
          `https://roborock.zhiye.com/${channel}/detail?jobAdId=${f.beisen.Id}`,
        );
      }
      if (key.endsWith('.beisen')) {
        expect(adapter.metadata.company.slug).toBe('unitree');
        expect(normalized.job.externalJobId).toBe(f.beisen.Id);
        expect(normalized.provenance.recruitmentCategory).toBe('$.CategoryId');
        expect(normalized.job.detailUrl).toBe(
          `https://unitree.zhiye.com/${channel === 'campus' ? 'campus' : 'social'}/detail?jobAdId=${f.beisen.Id}`,
        );
      }
      if (key === 'unitree.social') {
        expect(adapter.metadata.recruitmentType).toBe('social');
        expect(normalized.sourcePrivateJson).toMatchObject({ officialRecruitmentType: '1,2' });
        expect(normalized.provenance.recruitmentCategory).toContain('confirmed as social by user');
      }
    }
    // 合并岗位只纳入开放的机器人分支，拒绝其他主体和带关闭后缀的分支。
    const ctx = context('hikrobot.campus', (request) =>
      request.url.includes('findIdMerge')
        ? hik([
            { ...f.hikCampus, id: 'c'.repeat(32), mergeRootId: f.hikCampus.id, mergeType: 1 },
            {
              ...f.hikCampus,
              id: 'd'.repeat(32),
              mergeRootId: f.hikCampus.id,
              mergeType: 1,
              adNeedDept: '其他公司',
              postContent: '其他主体正文',
            },
            {
              ...f.hikCampus,
              id: 'e'.repeat(32),
              mergeRootId: f.hikCampus.id,
              mergeType: 1,
              adNeedDept: '海康机器人(已关闭)',
              postContent: '关闭分支正文',
            },
          ])
        : hik({
            ...f.hikCampus,
            mergeType: 2,
            postContent: null,
            postRequire: null,
            workPlace: null,
          }),
    );
    const detail = await runtime.registry.resolve('hikrobot.campus', {}).adapter.fetchDetail?.(
      {
        externalJobId: f.hikCampus.id,
        sourceUrl: `https://campushr.hikvision.com/JobDetails.html?id=${f.hikCampus.id}`,
        raw: {},
      },
      ctx,
    );
    expect(detail).toMatchObject({
      description: expect.stringContaining('合成研发职责') as unknown,
      locations: ['杭州市'],
    });
    expect(JSON.stringify(detail)).not.toMatch(/其他主体正文|关闭分支正文/);
  });

  it('石头科技通过职位类型字典下推职类，不能串用招聘类别或限制城市', async () => {
    const key = 'roborock.campus';
    const ctx = context(key, (request) => {
      const body: unknown = JSON.parse(request.body ?? '{}');
      expect(body).toMatchObject({ Category: ['2'], PortalId: '' });
      expect(body).not.toHaveProperty('LocId');
      if (request.url.endsWith('/GetJobAdSearchConditions')) {
        expect(body).toMatchObject({ displayFilters: ['ClassificationOne'] });
        return {
          Code: 200,
          Data: [
            {
              Name: '职位类型',
              Value: 'ClassificationOne',
              Data: [{ Value: 17, Text: '研发类' }],
            },
          ],
        };
      }
      expect(body).toMatchObject({ ClassificationOne: [17] });
      return { Code: 200, Count: 1, Data: [{ ...f.beisen, ClassificationOne: '研发类' }] };
    });
    const result = await discover(key, { ...ctx, categoryIds: ['研发类'] });
    expect(runtime.registry.resolve(key, {}).adapter.categoryId?.(result.jobs[0]?.raw)).toBe(
      '研发类',
    );
    const wrong = context(key, () => ({
      Code: 200,
      Count: 1,
      Data: [{ ...f.beisen, CategoryId: '3' }],
    }));
    await expect(discover(key, wrong)).rejects.toThrow(/category/);
  });

  it('stops on a full Hikrobot last page and rejects an incorrect page echo', async () => {
    const key = 'hikrobot.social';
    const last = {
      pageNum: 1,
      pageSize: 100,
      total: 100,
      hasNextPage: false,
      isLastPage: true,
      list: Array.from({ length: 100 }, (_, i) => ({ postSecureId: String(i).padStart(32, '0') })),
    };
    const reply = vi.fn(() => hik(last));
    const result = await discover(key, context(key, reply));
    expect(reply).toHaveBeenCalledTimes(1);
    expect(result.complete).toMatchObject({
      coverage: 'complete',
      discoveredCount: 100,
      diagnostics: { reason: null, absenceReliable: true },
    });
    await expect(
      discover(
        key,
        context(key, () => hik({ ...last, pageNum: 2 })),
      ),
    ).rejects.toMatchObject({ category: 'parse_changed' });
  });

  it('keeps both Unitree social identities and consumes every Beisen page without title-based classification', async () => {
    const social = runtime.catalog.find((entry) => entry.channel.slug === 'unitree-social');
    expect(
      social?.sources.map((source) => [source.adapterKey, source.id, source.coverageRole]),
    ).toEqual([
      ['unitree.social.beisen', '018f0000-0000-7000-8000-000000000420', 'required'],
      ['unitree.social', '018f0000-0000-7000-8000-000000000417', 'required'],
    ]);
    // 1、同名且用工性质相同的广告仍依官方类别归类，跨页保留不同 UUID。
    for (const [channel, categoryId] of [
      ['intern', '3'],
      ['campus', '2'],
      ['social', '1'],
    ] as const) {
      const key = `unitree.${channel}.beisen`;
      const pages: number[] = [];
      const ctx = context(key, (request) => {
        const body = JSON.parse(request.body ?? '{}') as { PageIndex: number; PageSize: number };
        expect(body.PageSize).toBe(100);
        pages.push(body.PageIndex);
        return {
          Code: 200,
          Count: 101,
          Data: Array.from({ length: body.PageIndex === 0 ? body.PageSize : 1 }, (_, index) => ({
            ...f.beisen,
            Id: `00000000-0000-4000-8000-${String(body.PageIndex * body.PageSize + index).padStart(12, '0')}`,
            CategoryId: categoryId,
          })),
        };
      });
      const result = await discover(key, ctx);
      expect(pages).toEqual([0, 1]);
      expect(result.complete?.coverage).toBe('complete');
      expect(new Set(result.jobs.map((job) => job.externalJobId)).size).toBe(101);
      for (const job of result.jobs) {
        const normalized = await runtime.registry
          .resolve(key, {})
          .adapter.normalize({ discovered: job, detail: null }, ctx);
        expect(normalized.job.recruitmentCategory).toBe(
          channel === 'intern' ? 'internship' : channel,
        );
      }
      // 2、上游忽略类别过滤时仍须拒绝。
      const wrong = { ...f.beisen, CategoryId: categoryId === '1' ? '2' : '1' };
      await expect(
        discover(
          key,
          context(key, () => ({ Code: 200, Count: 1, Data: [wrong] })),
        ),
      ).rejects.toThrow(/category/);
      // 3、单条正文损坏只在归一化时失败，后续合法记录继续可用。
      const broken = { ...f.beisen, CategoryId: categoryId, Duty: null, Require: null };
      const valid = {
        ...f.beisen,
        CategoryId: categoryId,
        Id: '00000000-0000-4000-8000-000000000002',
      };
      const mixed = context(key, () => ({ Code: 200, Count: 2, Data: [broken, valid] }));
      const { jobs } = await discover(key, mixed);
      expect(jobs.map((job) => job.externalJobId)).toEqual([broken.Id, valid.Id]);
      const [bad, good] = jobs;
      if (!bad || !good) throw new Error('Missing fixture rows.');
      const adapter = runtime.registry.resolve(key, {}).adapter;
      await expect(async () =>
        adapter.normalize({ discovered: bad, detail: null }, mixed),
      ).rejects.toThrow(/body/);
      await expect(
        adapter.normalize({ discovered: good, detail: null }, mixed),
      ).resolves.toMatchObject({ job: { externalJobId: valid.Id } });
    }
  });

  it('rejects upstream errors and identity drift, detects stalled pagination and excludes paused DJI jobs only after checking raw pages', async () => {
    for (const key of [
      'inovance.campus',
      'estun.campus',
      'lead.social',
      'unitree.social',
      'unitree.intern.beisen',
      'unitree.campus.beisen',
      'unitree.social.beisen',
      'hikrobot.campus',
      'hikrobot.social',
    ]) {
      await expect(
        discover(
          key,
          context(key, () => ({ code: 401, Code: 401, status: 401, data: null })),
        ),
      ).rejects.toThrow();
    }
    for (const row of [
      { ...f.inovance, recruitType: '2' },
      { ...f.inovance, jobDescription: '<p></p>', jobRequirement: null },
      { ...f.inovance, adId: '' },
    ])
      await expect(
        discover(
          'inovance.campus',
          context('inovance.campus', () => ({ code: 200, data: { total: 1, records: [row] } })),
        ),
      ).rejects.toThrow();
    const full = Array.from({ length: 100 }, (_, index) => ({
      ...f.inovance,
      adId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    }));
    const stalled = await discover(
      'inovance.campus',
      context('inovance.campus', () => ({ code: 200, data: { total: 200, records: full } })),
    );
    expect(stalled.complete).toMatchObject({
      coverage: 'partial',
      diagnostics: { reason: 'pagination_not_advanced', absenceReliable: false },
    });
    expect(() =>
      parseDjiPage({
        jobStats: { orgId: 'dji', total: 1 },
        jobs: [{ ...f.dji, orgId: 'different' }],
      }),
    ).toThrow();
    const adapter = runtime.registry.resolve('hikrobot.social', {}).adapter;
    const ctx = context('hikrobot.social', () =>
      hik({ ad: { ...f.hikSocial, adIdStr: 'f'.repeat(32) } }),
    );
    await expect(
      adapter.fetchDetail?.(
        { externalJobId: f.hikSocial.adIdStr, sourceUrl: 'https://job.hikrobotics.com/', raw: {} },
        ctx,
      ),
    ).rejects.toThrow(/identity/);
    const request: SourcePageCollectionRequest = {
      sourceKey: 'dji.social',
      requestId: 'fixture',
      url: djiSites.social,
      allowedHosts: ['apply.careers.dji.com'],
      signal: new AbortController().signal,
      timeoutMs: 30000,
      maximumPages: 10,
      maximumResponseBytes: 1000000,
      pageSize: 50,
      listEndpointPath: '/api/outer/ats-apply/website/jobs/v2',
      responseShape: 'dji-moka',
    };
    const fakePage = {
      goto: vi.fn(),
      url: () => djiSites.social,
      waitForFunction: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
      evaluate: vi.fn().mockResolvedValue({
        jobStats: { orgId: 'dji', total: 2 },
        jobs: [f.dji, { ...f.dji, id: '00000000-0000-4000-8000-000000000002', status: 'pause' }],
      }),
    };
    await expect(
      collectDjiPages(fakePage as unknown as Page, { ...request, url: 'https://example.com' }, {}),
    ).rejects.toThrow(/identity/);
    const collected = await collectDjiPages(fakePage as unknown as Page, request, {});
    expect(collected.pages[0]?.records).toHaveLength(1);
    expect(collected.diagnostics).toMatchObject({
      expectedCount: 1,
      absenceReliable: true,
      pageCounts: [{ page: 1, total: 2, returned: 2, duplicateIds: 0 }],
    });
    expect(fakePage.close).toHaveBeenCalled();
  });
});
