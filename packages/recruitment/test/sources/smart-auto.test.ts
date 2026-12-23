import { assertExamples } from '../../../../scripts/test/examples.js';
import { describe, it, expect } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import {
  canonicalizeOfficialUrl,
  type DiscoveryEvent,
  type DiscoveredJob,
  type DiscoverContext,
  type JobSourceAdapter,
  type SourceHttpRequest,
  type SourceHttpResponse,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { smartAutoIndustryPackage } from '../../src/sources/catalog/industries/smart-auto.js';
import { createBydAdapter, bydDetailUrl } from '../../src/sources/companies/byd/adapter.js';
import {
  createLixiangAdapter,
  createLixiangSocialInternAdapter,
} from '../../src/sources/companies/lixiang/adapter.js';
import { createHorizonAdapter } from '../../src/sources/companies/horizon/adapter.js';
import { createNioInternAdapter } from '../../src/sources/companies/nio/adapter.js';
import { createMomentaCampusAdapter } from '../../src/sources/companies/momenta/adapter.js';
import { createFeishuChannelAdapter } from '../../src/sources/shared/feishu/adapter.js';
import {
  requiredJsonConfigSchema,
  publicData,
  type RequiredJsonConfig,
} from '../../src/sources/shared/required-json/adapter.js';
import { autoFixtures as f } from '../fixtures/smart-auto.js';

/** 使用生产请求构造器，响应全部由合成协议端提供。 */
function context(reply: (r: SourceHttpRequest) => unknown): DiscoverContext<RequiredJsonConfig> {
  return {
    companyId: parseId('018f0000-0000-7000-8000-000000000121', 'Company'),
    sourceId: parseId('018f0000-0000-7000-8000-000000000300', 'JobSource'),
    requestId: 'fixture',
    config: requiredJsonConfigSchema.parse({ maximumPages: 3 }),
    cursor: null,
    signal: new AbortController().signal,
    timeoutMs: 1000,
    http: {
      request: <T>(r: SourceHttpRequest) =>
        Promise.resolve({
          status: 200,
          url: r.url,
          headers: new Headers(),
          body: reply(r),
        } as SourceHttpResponse<T>),
    },
  };
}
/** 理想官方分页回显。 */
function liPage(items: unknown[], total = items.length, page = 1): unknown {
  return { code: 0, data: { items, total_count: total, page, page_size: 100 } };
}
/** 收集真实发现事件，同时保留供详情测试使用的摘要。 */
async function collectDiscovery<C, D>(
  adapter: JobSourceAdapter<C, D>,
  ctx: DiscoverContext<C>,
): Promise<{ jobs: DiscoveredJob[]; complete: Extract<DiscoveryEvent, { type: 'complete' }> }> {
  const jobs: DiscoveredJob[] = [];
  let complete: Extract<DiscoveryEvent, { type: 'complete' }> | undefined;
  for await (const event of adapter.discover(ctx)) {
    if (event.type === 'job') jobs.push(event.job);
    if (event.type === 'complete') complete = event;
  }
  if (!complete) throw new Error('Missing completion');
  return { jobs, complete };
}

/** 测试必需数据和方法缺失时直接报错，不用非空断言隐藏失败。 */
function requireValue<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing fixture value');
  return value;
}

describe('smart-auto industry (AUTO-001..005)', () => {
  it('按已核实的独立招聘主体装配汽车行业，保留原有企业和来源', () => {
    const runtime = createFirstPartySourceComposition([smartAutoIndustryPackage]);
    expect(runtime.catalog).toHaveLength(54);
    expect(runtime.registry.keys()).toHaveLength(58);
    expect([...new Set(runtime.catalog.map((e) => e.company.slug))]).toEqual([
      'byd',
      'nio',
      'xpeng',
      'lixiang',
      'momenta',
      'horizon',
      'ponyai',
      'weride',
      'zyt',
      'desaysv',
      'hesai',
      'leapmotor',
      'geely',
      'zeekr',
      'blacksesame',
      'robosense',
      'zeron',
      'hirain',
    ]);
    expect(
      runtime.catalog.filter((e) => !e.channel.enabledByDefault).map((e) => e.channel.slug),
    ).toEqual(['zeekr-intern', 'zeekr-campus']);
    expect(
      runtime.catalog.every(
        (e) =>
          Boolean(e.sources.length) === e.channel.enabledByDefault &&
          e.sources.every((s) => s.enabledByDefault && s.supportStatus === 'supported'),
      ),
    ).toBe(true);
    const all = createFirstPartySourceComposition();
    expect([...all.companyIdsByIndustry.keys()]).toEqual([
      'artificial-intelligence',
      'banking',
      'embodied-intelligence',
      'fintech',
      'gaming',
      'internet-technology',
      'new-energy',
      'quant-securities',
      'semiconductor',
      'smart-auto',
      'smart-manufacturing',
      'telecom',
    ]);
    expect(all.companyIdsByIndustry.get('smart-auto')).toEqual(
      runtime.companyIdsByIndustry.get('smart-auto'),
    );
  });
  it('rejects business failures and malformed envelopes', () => {
    for (const value of [{ code: 4001, data: null }, { code: 1, data: [] }, { data: [] }])
      expect(() => publicData(value)).toThrow();
  });
  it('limits all smart-auto sources to one request per second without bursts', () => {
    const runtime = createFirstPartySourceComposition([smartAutoIndustryPackage]);
    for (const entry of runtime.catalog) {
      for (const source of entry.sources) {
        expect(source.defaultRateLimit).toEqual({ requestsPerMinute: 60, burst: 1 });
        expect(runtime.rateLimits.get(source.adapterKey)).toEqual(source.defaultRateLimit);
        expect(
          runtime.registry.resolve(source.adapterKey, source.config).metadata.defaultRateLimit,
        ).toEqual(source.defaultRateLimit);
      }
    }
  });
  it('uses BYD record offsets and preserves opaque official detail links', async () => {
    const offsets: number[] = [];
    const a = createBydAdapter('social');
    const ctx = context((r) => {
      expect(r.sourceKey).toBe('byd.social');
      const b = JSON.parse(r.body ?? '{}') as { pageNum: number; pageSize: number };
      expect(b.pageSize).toBe(100);
      expect(b).toMatchObject({ positionTypeArr: ['003091', '0030117'], positionCityArr: [] });
      offsets.push(b.pageNum);
      return {
        code: 0,
        data: {
          total: 101,
          data: Array.from({ length: b.pageNum === 0 ? 100 : 1 }, (_, i) => ({
            ...f.bydSocial,
            id: String(90001 + b.pageNum + i),
          })),
        },
      };
    });
    const result = await collectDiscovery(a, { ...ctx, categoryIds: ['003091', '0030117'] });
    expect(offsets).toEqual([0, 100]);
    expect(result.jobs).toHaveLength(101);
    const url = bydDetailUrl('social', '2125423639426760706');
    expect(canonicalizeOfficialUrl(url, ['job.byd.com'])).toBe(url);
    expect(() => bydDetailUrl('social', '../bad')).toThrow();
  });
  it('discovers current BYD campus batch and keeps all detail directions', async () => {
    const a = createBydAdapter('intern');
    const ctx = context((r) => {
      if (r.url.endsWith('postEntryConfig/list'))
        return { code: 0, data: [{ batch: '2099', campusNature: '008502', status: '00111' }] };
      if (r.url.includes('queryPositionList')) {
        expect(JSON.parse(r.body ?? '{}')).toMatchObject({
          batch: '2099',
          campusNature: '008502',
          jobType: ['IT', '物流'],
          workPlace: [],
          pageIndex: 1,
        });
        return {
          code: 0,
          data: [{ ...f.bydSchool, jobType: 'IT,技术支持,物流' }],
          page: { pageIndex: 1, pageSize: 100, totalCount: 1 },
        };
      }
      return { code: 0, data: f.bydSchool };
    });
    const result = await collectDiscovery(a, { ...ctx, categoryIds: ['IT', '物流'] });
    const job = requireValue(result.jobs[0]);
    expect(a.categoryId?.(job.raw)).toEqual(['IT', '技术支持', '物流']);
    const detail = await requireValue(a.fetchDetail)(job, ctx);
    const n = await a.normalize({ discovered: job, detail }, ctx);
    expect(n.job.description).toContain('方向甲');
    expect(n.job.description).toContain('方向乙');
    expect(n.job.recruitmentCategory).toBe('internship');
  });
  it('filters Li Auto campus/internship by official fields and requires a matching full detail', async () => {
    const a = createLixiangAdapter('intern');
    let bad = false;
    const ctx = context((r) =>
      r.url.includes('/detail?')
        ? { code: 0, data: { ...f.li, id: bad ? 9 : f.li.id } }
        : liPage([f.li, { ...f.li, id: 90002, job_mode: '201' }]),
    );
    const result = await collectDiscovery(a, ctx);
    expect(result.jobs).toHaveLength(1);
    const job = requireValue(result.jobs[0]);
    const detail = await requireValue(a.fetchDetail)(job, ctx);
    const n = await a.normalize({ discovered: job, detail }, ctx);
    expect(n.job.description).toContain('掌握合成训练流程');
    expect(n.job.description).not.toContain('<p>');
    expect(() => a.normalize({ discovered: job, detail: null }, ctx)).toThrow();
    bad = true;
    await expect(requireValue(a.fetchDetail)(job, ctx)).rejects.toThrow();
  });
  it('理想直接传入同名节点的全部编号，不请求字典或附加地点', async () => {
    const adapter = createLixiangAdapter('intern');
    const ctx = context((request) => {
      const params = new URL(request.url).searchParams;
      expect(params.get('job_function_ids')).toBe('19,20');
      expect(params.has('location_ids')).toBe(false);
      return liPage([f.li]);
    });
    const result = await collectDiscovery(adapter, { ...ctx, categoryIds: ['19', '20'] });
    expect(result.jobs).toHaveLength(1);
  });
  it('registers two required physical sources under Li Auto internship (AUTO-010)', () => {
    const runtime = createFirstPartySourceComposition([smartAutoIndustryPackage]);
    const entry = requireValue(runtime.catalog.find((e) => e.channel.slug === 'lixiang-intern'));
    expect(entry.sources.map((s) => [s.id, s.adapterKey, s.coverageRole])).toEqual([
      ['018f0000-0000-7000-8000-000000000309', 'lixiang.intern', 'required'],
      ['018f0000-0000-7000-8000-000000000318', 'lixiang.intern.social', 'required'],
    ]);
    for (const source of entry.sources) {
      const { metadata } = runtime.registry.resolve(source.adapterKey, source.config);
      expect(metadata.key).toBe(source.adapterKey);
      expect(metadata.canonicalEntryUrl).toBe(source.baseUrl);
      expect(metadata.recruitmentType).toBe(source.recruitmentType);
    }
  });
  it('paginates social-portal internships independently and normalizes required details (AUTO-010)', async () => {
    const adapter = createLixiangSocialInternAdapter();
    const pages: number[] = [];
    const internship = { ...f.li, hire_mode: 1, job_mode: '301' };
    const ctx = context((request) => {
      expect(request.sourceKey).toBe('lixiang.intern.social');
      const url = new URL(request.url);
      if (url.pathname.endsWith('/job/detail'))
        return { code: 0, data: { ...internship, id: Number(url.searchParams.get('job_id')) } };
      expect(url.pathname).toContain('/social/job-page');
      const page = Number(url.searchParams.get('page'));
      pages.push(page);
      return liPage(
        page === 1
          ? [
              internship,
              {
                ...f.li,
                id: 90002,
                hire_mode: 1,
                job_mode: '101',
                title: '实习字样不改变正式社招性质',
              },
              ...Array.from({ length: 98 }, (_, i) => ({
                ...f.li,
                id: 90100 + i,
                job_mode: '201',
              })),
            ]
          : [{ ...internship, id: 90003 }],
        101,
        page,
      );
    });
    const result = await collectDiscovery(adapter, ctx);
    expect(pages).toEqual([1, 2]);
    expect(result.jobs.map((job) => job.externalJobId)).toEqual(['90001', '90003']);
    expect(result.complete).toMatchObject({
      coverage: 'complete',
      pages: 2,
      discoveredCount: 2,
      diagnostics: { absenceReliable: true },
    });
    for (const job of result.jobs) {
      const detail = await requireValue(adapter.fetchDetail)(job, ctx);
      const normalized = await adapter.normalize({ discovered: job, detail }, ctx);
      expect(normalized.job.recruitmentCategory).toBe('internship');
      expect(normalized.job.detailUrl).toBe(
        `https://www.lixiang.com/employ/detail/${job.externalJobId}.html`,
      );
      expect(normalized.job.description).toContain('掌握合成训练流程');
    }
  });
  it('keeps social-portal internship truncation and failures isolated (AUTO-010)', async () => {
    const adapter = createLixiangSocialInternAdapter();
    const ctx = context(() =>
      liPage(
        Array.from({ length: 100 }, (_, i) => ({ ...f.li, id: 90001 + i })),
        200,
      ),
    );
    ctx.config.maximumPages = 1;
    expect((await collectDiscovery(adapter, ctx)).complete).toMatchObject({
      coverage: 'partial',
      diagnostics: { absenceReliable: false, reason: 'maximum_pages_reached' },
    });
    await expect(
      collectDiscovery(
        adapter,
        context(() => ({ code: 1, data: null })),
      ),
    ).rejects.toThrow();
    for (const [channel, portal] of [
      ['intern', 'school'],
      ['campus', 'school'],
      ['social', 'social'],
    ] as const) {
      await collectDiscovery(
        createLixiangAdapter(channel),
        context((request) => {
          expect(request.sourceKey).toBe(`lixiang.${channel}`);
          expect(request.url).toContain(`/${portal}/job-page`);
          return liPage([]);
        }),
      );
    }
  });
  it('rejects wrong page echoes and bodies that are empty after HTML conversion', async () => {
    const a = createLixiangAdapter('intern');
    await expect(
      collectDiscovery(
        a,
        context(() => liPage([f.li], 1, 2)),
      ),
    ).rejects.toThrow();
    const job = {
      externalJobId: String(f.li.id),
      sourceUrl: 'https://www.lixiang.com/employ/detail/90001.html',
      raw: f.li,
    };
    await expect(
      requireValue(a.fetchDetail)(
        job,
        context(() => ({ code: 0, data: { ...f.li, description: '<p> </p>', requirements: '' } })),
      ),
    ).rejects.toThrow();
  });
  it('accepts Li Auto merged full text and official 301 internships without guessing from titles', async () => {
    for (const channel of ['social', 'intern'] as const) {
      const adapter = createLixiangAdapter(channel);
      const rows = [
        { ...f.li, id: 90001, hire_mode: 1, job_mode: '301' },
        { ...f.li, id: 90002, hire_mode: 1, job_mode: '101', title: '包含实习字样但官方为全职' },
      ];
      const result = await collectDiscovery(
        adapter,
        context(() => liPage(rows)),
      );
      expect(result.jobs.map((j) => j.externalJobId)).toEqual([
        channel === 'intern' ? '90001' : '90002',
      ]);
      const job = requireValue(result.jobs[0]);
      const row = requireValue(rows.find((r) => String(r.id) === job.externalJobId));
      for (const body of [
        { description: '<p>完整职责及要求</p>', requirements: '' },
        { description: '', requirements: '<p>完整职责及要求</p>' },
      ]) {
        const detail = await requireValue(adapter.fetchDetail)(
          job,
          context(() => ({ code: 0, data: { ...row, ...body } })),
        );
        expect(detail.description).toContain('完整职责及要求');
        expect(detail.description).not.toContain('<p>');
      }
    }
    await expect(
      collectDiscovery(
        createLixiangAdapter('social'),
        context(() => liPage([{ ...f.li, job_mode: '999' }])),
      ),
    ).rejects.toThrow();
  });
  assertExamples([5, 12, 15])(
    'uses Horizon response capacity %i for full and short pages',
    async (pageSize) => {
      const adapter = createHorizonAdapter('social');
      const pages: { page: number; requestedSize: number }[] = [];
      const result = await collectDiscovery(
        adapter,
        context((r) => {
          const params = new URLSearchParams(r.body);
          const page = Number(params.get('currentPage'));
          const requestedSize = Number(params.get('pageSize'));
          pages.push({ page, requestedSize });
          return {
            state: '200',
            type: 'success',
            data: {
              pageForm: {
                pageSize,
                currentPage: page,
                dataCount: pageSize + 1,
                pageData: Array.from({ length: page === 1 ? pageSize : 1 }, (_, i) => ({
                  ...f.horizon,
                  postId: (page * 100 + i).toString(16),
                  recruitType: 2,
                })),
              },
            },
          };
        }),
      );
      expect(pages).toEqual([
        { page: 1, requestedSize: 100 },
        { page: 2, requestedSize: pageSize },
      ]);
      expect(result.jobs).toHaveLength(pageSize + 1);
      expect(result.complete).toMatchObject({
        coverage: 'complete',
        diagnostics: { absenceReliable: true },
      });
    },
  );
  it('uses actual Horizon records when the declared total drifts', async () => {
    const result = await collectDiscovery(
      createHorizonAdapter('intern'),
      context((r) => {
        const page = Number(new URLSearchParams(r.body).get('currentPage'));
        return {
          state: '200',
          type: 'success',
          data: {
            pageForm: {
              pageSize: 2,
              currentPage: page,
              dataCount: page === 1 ? 2 : 20,
              pageData: Array.from({ length: page === 1 ? 2 : 1 }, (_, i) => ({
                ...f.horizon,
                postId: (page * 100 + i).toString(16),
                recruitType: 12,
              })),
            },
          },
        };
      }),
    );
    expect(result.jobs).toHaveLength(3);
    expect(result.complete).toMatchObject({
      coverage: 'complete',
      pages: 2,
      discoveredCount: 3,
      diagnostics: { reason: null, totalChanged: true, absenceReliable: false },
    });
  });
  assertExamples(['zero', 'overflow', 'changed', 'wrong-page'])(
    'rejects invalid Horizon pagination: %s',
    async (mode) => {
      await expect(
        collectDiscovery(
          createHorizonAdapter('social'),
          context((r) => {
            const page = Number(new URLSearchParams(r.body).get('currentPage'));
            return {
              state: '200',
              type: 'success',
              data: {
                pageForm: {
                  pageSize: mode === 'zero' ? 0 : mode === 'changed' && page === 2 ? 12 : 15,
                  currentPage: mode === 'wrong-page' ? 2 : page,
                  dataCount: 30,
                  pageData: Array.from(
                    { length: mode === 'overflow' ? 16 : page === 1 ? 15 : 1 },
                    (_, i) => ({
                      ...f.horizon,
                      postId: (page * 100 + i).toString(16),
                      recruitType: 2,
                    }),
                  ),
                },
              },
            };
          }),
        ),
      ).rejects.toThrow();
    },
  );
  assertExamples(['complete', 'partial', 'failure', 'empty'])(
    'merges NIO internship portals and propagates %s',
    async (mode) => {
      const adapter = createNioInternAdapter();
      const visited: string[] = [];
      const ctx = {
        ...context(() => null),
        config: adapter.configSchema.parse({}),
        page: {
          snapshot: () => Promise.reject(new Error('unused')),
          collect: (request: SourcePageCollectionRequest) => {
            visited.push(request.url);
            const social = request.url.includes('/index/');
            if (social && mode === 'failure') return Promise.reject(new Error('portal failed'));
            const rows = social
              ? [
                  f.feishu,
                  {
                    ...f.feishu,
                    id: '90002',
                    detailUrl: 'https://nio.jobs.feishu.cn/index/position/90002/detail',
                  },
                  {
                    ...f.feishu,
                    id: '90003',
                    recruit_type: { id: '101', name: '全职', parent: { id: '1', name: '社招' } },
                  },
                ]
              : [f.feishu];
            return Promise.resolve({
              coverage: social && mode === 'partial' ? ('partial' as const) : ('complete' as const),
              diagnostics: {
                reason: social && mode === 'partial' ? 'maximum_pages_reached' : null,
                retryable: false,
              },
              pages: [
                {
                  page: 1,
                  url: request.url,
                  total: mode === 'empty' ? 0 : rows.length,
                  records: mode === 'empty' ? [] : rows,
                  capturedAt: 0,
                },
              ],
            });
          },
        },
      };
      if (mode === 'failure') {
        await expect(collectDiscovery(adapter, ctx)).rejects.toThrow('portal failed');
      } else {
        const result = await collectDiscovery(adapter, ctx);
        expect(result.jobs.map((j) => j.externalJobId)).toEqual(
          mode === 'empty' ? [] : ['90001', '90002'],
        );
        expect(result.complete).toMatchObject({
          pages: 2,
          discoveredCount: mode === 'empty' ? 0 : 2,
          coverage: mode === 'partial' ? 'partial' : 'complete',
          diagnostics: { absenceReliable: mode !== 'partial' },
        });
        if (mode !== 'empty') {
          const normalized = await adapter.normalize(
            { discovered: requireValue(result.jobs[1]), detail: null },
            ctx,
          );
          expect(normalized.job.detailUrl).toContain('/index/position/90002/detail');
          expect(normalized.job.recruitmentCategory).toBe('internship');
        }
      }
      expect(visited).toEqual([
        'https://nio.jobs.feishu.cn/campus/position/list',
        'https://nio.jobs.feishu.cn/index/position/list',
      ]);
    },
  );
  assertExamples([
    'complete',
    'partial',
    'failure',
    'empty-body',
    'unrelated-empty-body',
    'prefer-full-body',
    'empty',
  ])(
    'merges Momenta campus portals with portal-specific fallbacks and propagates %s (AUTO-009)',
    async (mode) => {
      const adapter = createMomentaCampusAdapter();
      const visited: string[] = [];
      const campusType = { id: '201', name: '正式', parent: { id: '2', name: '校招' } };
      const ctx = {
        ...context(() => null),
        config: adapter.configSchema.parse({}),
        categoryIds: ['7103741628271692062'],
        page: {
          snapshot: () => Promise.reject(new Error('unused')),
          collect: (request: SourcePageCollectionRequest) => {
            visited.push(request.url);
            expect(request.sourceKey).toBe('momenta.campus');
            expect(request.minimumRequestIntervalMs).toBe(1000);
            const intern = request.url.includes('/intern/');
            if (intern && mode === 'failure')
              return Promise.reject(new Error('intern portal failed'));
            const rows = (
              intern
                ? [
                    { ...f.feishu, id: '90001', recruit_type: campusType },
                    { ...f.feishu, id: '90002', recruit_type: campusType },
                    {
                      ...f.feishu,
                      id: '90003',
                      recruit_type: null,
                      ...(mode === 'unrelated-empty-body'
                        ? { description: '', requirement: '' }
                        : {}),
                    },
                    {
                      ...f.feishu,
                      id: '90004',
                      ...(mode === 'unrelated-empty-body'
                        ? { description: '', requirement: '' }
                        : {}),
                    },
                    {
                      ...f.feishu,
                      id: '90005',
                      recruit_type: campusType,
                      ...(mode === 'empty-body' ? { description: '', requirement: '' } : {}),
                    },
                  ]
                : [
                    {
                      ...f.feishu,
                      recruit_type: null,
                      ...(mode === 'prefer-full-body' ? { description: '', requirement: '' } : {}),
                    },
                  ]
            ).map((row) => ({
              ...row,
              detailUrl: `https://momenta.jobs.feishu.cn/${intern ? 'intern' : 'campus'}/position/${row.id}/detail`,
            }));
            return Promise.resolve({
              coverage: intern && mode === 'partial' ? ('partial' as const) : ('complete' as const),
              diagnostics: {
                reason: intern && mode === 'partial' ? 'maximum_pages_reached' : null,
                retryable: false,
              },
              pages: [
                {
                  page: 1,
                  url: request.url,
                  records: mode === 'empty' ? [] : rows,
                  total: mode === 'empty' ? 0 : rows.length,
                  capturedAt: 0,
                },
              ],
            });
          },
        },
      };
      if (mode === 'failure') {
        await expect(collectDiscovery(adapter, ctx)).rejects.toThrow('intern portal failed');
      } else {
        const result = await collectDiscovery(adapter, ctx);
        expect(result.jobs.map((job) => job.externalJobId)).toEqual(
          mode === 'empty' ? [] : ['90001', '90002', '90005'],
        );
        const complete = mode !== 'partial';
        expect(result.complete).toMatchObject({
          pages: 2,
          coverage: complete ? 'complete' : 'partial',
          discoveredCount: result.jobs.length,
          diagnostics: { absenceReliable: complete },
        });
        for (const job of result.jobs) {
          if (job.skip) continue;
          const normalized = await adapter.normalize({ discovered: job, detail: null }, ctx);
          expect(normalized.job.recruitmentCategory).toBe('campus');
          expect(normalized.job.detailUrl).toContain(
            job.externalJobId === '90001' && mode !== 'prefer-full-body' ? '/campus/' : '/intern/',
          );
        }
        expect(result.jobs.filter((job) => job.skip).map((job) => job.externalJobId)).toEqual(
          mode === 'empty-body' ? ['90005'] : [],
        );
      }
      expect(visited).toEqual([
        'https://momenta.jobs.feishu.cn/campus/position/list?functionCategory=7103741628271692062',
        'https://momenta.jobs.feishu.cn/intern/position/list',
      ]);
    },
  );
  it('does not infer absence from repeated, truncated or changed-total pages', async () => {
    const a = createLixiangAdapter('intern');
    for (const mode of ['repeat', 'truncate', 'change'] as const) {
      const ctx = context((r) => {
        const page = Number(new URL(r.url).searchParams.get('page'));
        const rows = Array.from({ length: mode === 'change' && page === 2 ? 1 : 100 }, (_, i) => ({
          ...f.li,
          id: 90001 + i + (mode === 'repeat' ? 0 : page * 100),
        }));
        return liPage(rows, mode === 'change' && page === 2 ? 101 : 300, page);
      });
      if (mode === 'truncate') ctx.config.maximumPages = 1;
      const result = await collectDiscovery(a, ctx);
      expect(result.complete.diagnostics?.absenceReliable).toBe(false);
    }
  });
  it('accepts a genuine empty successful page', async () => {
    const a = createLixiangAdapter('intern');
    const result = await collectDiscovery(
      a,
      context(() => liPage([])),
    );
    expect(result.jobs).toHaveLength(0);
    expect(result.complete.diagnostics?.absenceReliable).toBe(true);
  });
  it('discovers Feishu IDs with empty bodies without downgrading coverage', async () => {
    const a = createFeishuChannelAdapter({
      company: { slug: 'nio', name: '蔚来' },
      channel: 'intern',
      entryUrl: 'https://nio.jobs.feishu.cn/campus/position/list',
    });
    const ctx = {
      ...context(() => null),
      config: a.configSchema.parse({}),
      page: {
        snapshot: () => Promise.reject(new Error('unused')),
        collect: () =>
          Promise.resolve({
            coverage: 'complete' as const,
            pages: [
              {
                page: 1,
                url: a.metadata.canonicalEntryUrl,
                total: 2,
                capturedAt: 0,
                records: [
                  f.feishu,
                  { ...f.feishu, id: '90002', description: null, requirement: null },
                ],
              },
            ],
          }),
      },
    };
    const result = await collectDiscovery(a, ctx);
    expect(result.jobs).toHaveLength(2);
    expect(result.jobs[1]?.skip).toEqual({
      reason: 'missing_official_body',
      recruitmentCategory: 'internship',
    });
    expect(result.complete).toMatchObject({
      coverage: 'complete',
      discoveredCount: 2,
      diagnostics: { reason: null, absenceReliable: true },
    });
    await expect(
      a.normalize(
        {
          discovered: {
            externalJobId: '90002',
            sourceUrl: f.feishu.detailUrl,
            raw: { ...f.feishu, id: '90002', description: null, requirement: null },
          },
          detail: null,
        },
        ctx,
      ),
    ).rejects.toThrow();
  });
  it('cleans ordinary route tracking while retaining encoded BYD campus routes exactly', () => {
    const url = bydDetailUrl('intern', '2120073960438673409');
    expect(canonicalizeOfficialUrl(url, ['job.byd.com'])).toBe(url);
    expect(
      canonicalizeOfficialUrl('https://job.byd.com/#/jobs?id=1&utm_source=x&sid=y', [
        'job.byd.com',
      ]),
    ).toBe('https://job.byd.com/#/jobs?id=1');
  });
  it('preserves Horizon employer and verifies suite/type/page', async () => {
    const a = createHorizonAdapter('intern');
    let wrong = false;
    const ctx = context((r) => {
      expect(r.sourceKey).toBe('horizon.intern');
      expect(r.url).toContain('SU6409ef49bef57c635fd390a6');
      return {
        state: '200',
        type: 'success',
        data: r.url.includes('listPositionDetail')
          ? { ...f.horizon, recruitType: wrong ? 2 : 12 }
          : { pageForm: { pageData: [f.horizon], dataCount: 1, currentPage: 1, pageSize: 12 } },
      };
    });
    const result = await collectDiscovery(a, ctx);
    const job = requireValue(result.jobs[0]);
    const detail = await requireValue(a.fetchDetail)(job, ctx);
    expect(detail.description).toContain('合成招聘主体');
    expect(detail.detailUrl).toContain('posDetail.html');
    wrong = true;
    await expect(requireValue(a.fetchDetail)(job, ctx)).rejects.toThrow();
    // 大易部分官方详情合并职责与要求，地点只在列表字段中提供；不能把字段缺失误认为正文缺失。
    const merged = {
      ...f.horizon,
      workPlaceStr: undefined,
      workPlaceList: [{ name: '上海' }],
      serviceCondition: undefined,
    };
    const mergedCtx = context((r) => ({
      state: '200',
      type: 'success',
      data: r.url.includes('listPositionDetail')
        ? merged
        : { pageForm: { pageData: [merged], dataCount: 1, currentPage: 1, pageSize: 12 } },
    }));
    const mergedJob = requireValue((await collectDiscovery(a, mergedCtx)).jobs[0]);
    const mergedDetail = await requireValue(a.fetchDetail)(mergedJob, mergedCtx);
    expect(mergedDetail.locations).toEqual(['上海']);
    expect(mergedDetail.description).toContain('工作职责');
    const blankCtx = context(() => ({
      state: '200',
      type: 'success',
      data: { ...merged, workContent: '<p></p>' },
    }));
    await expect(requireValue(a.fetchDetail)(mergedJob, blankCtx)).rejects.toThrow('body');
  });
  for (const channel of ['intern', 'campus', 'social'] as const)
    it(`filters Feishu ${channel} without title heuristics and preserves locations/full text`, async () => {
      const a = createFeishuChannelAdapter({
        company: { slug: 'nio', name: '蔚来' },
        channel,
        entryUrl: 'https://nio.jobs.feishu.cn/campus/position/list',
      });
      const rows = [
        f.feishu,
        {
          ...f.feishu,
          id: '90002',
          recruit_type: { id: '201', name: '正式', parent: { id: '2', name: '校招' } },
        },
        {
          ...f.feishu,
          id: '90003',
          recruit_type: { id: '101', name: '全职', parent: { id: '1', name: '社招' } },
        },
      ].map((r) => ({
        ...r,
        detailUrl: `https://nio.jobs.feishu.cn/campus/position/${r.id}/detail`,
      }));
      const ctx = {
        ...context(() => null),
        config: a.configSchema.parse({}),
        page: {
          snapshot: () => Promise.reject(new Error('unused')),
          collect: (request: SourcePageCollectionRequest) => {
            expect(request.minimumRequestIntervalMs).toBe(1000);
            return Promise.resolve({
              coverage: 'complete' as const,
              pages: [
                {
                  page: 1,
                  url: a.metadata.canonicalEntryUrl,
                  records: rows,
                  total: 3,
                  capturedAt: 0,
                },
              ],
            });
          },
        },
      };
      const result = await collectDiscovery(a, ctx);
      expect(result.jobs).toHaveLength(1);
      const n = await a.normalize({ discovered: requireValue(result.jobs[0]), detail: null }, ctx);
      expect(n.job.locations).toEqual(['合成城市']);
      expect(n.job.description).toContain('掌握合成训练流程');
    });
});
