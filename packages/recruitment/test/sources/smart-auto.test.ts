import { readDiscovery as collectDiscovery, sampleClient } from './offline-http.js';
import { describe, it, expect } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import {
  canonicalizeOfficialUrl,
  type DiscoverContext,
  type SourceHttpRequest,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { createBydAdapter, bydDetailUrl } from '../../src/sources/companies/byd/adapter.js';
import {
  createLixiangAdapter,
  createLixiangSocialInternAdapter,
} from '../../src/sources/companies/lixiang/adapter.js';
import { createHorizonAdapter } from '../../src/sources/companies/horizon/adapter.js';
import { createNioInternAdapter } from '../../src/sources/companies/nio/adapter.js';
import { createMomentaCampusAdapter } from '../../src/sources/companies/momenta/adapter.js';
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
    http: sampleClient(reply),
  };
}
/** 理想官方分页回显。 */
function liPage(items: unknown[], total = items.length, page = 1): unknown {
  return { code: 0, data: { items, total_count: total, page, page_size: 100 } };
}

/** 测试必需数据和方法缺失时直接报错，不用非空断言隐藏失败。 */
function requireValue<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing fixture value');
  return value;
}

describe('smart-auto industry (AUTO-001..005)', () => {
  it('rejects business failures and malformed envelopes', () => {
    for (const value of [{ code: 4001, data: null }, { code: 1, data: [] }, { data: [] }])
      expect(() => publicData(value)).toThrow();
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

  /** 独立指定大易实际页长、总数和用工类型，覆写回显以制造畸形分页。 */
  function horizonPage(
    page: number,
    pageSize: number,
    length: number,
    dataCount: number,
    recruitType = 2,
  ): unknown {
    const pageData = Array.from({ length }, (_, i) => ({
      ...f.horizon,
      postId: (page * 100 + i).toString(16),
      recruitType,
    }));
    return {
      state: '200',
      type: 'success',
      data: { pageForm: { pageSize, currentPage: page, dataCount, pageData } },
    };
  }
  it.each([5, 12, 15])('地平线使用回显页长 %i 继续分页', async (pageSize) => {
    const requests: number[] = [];
    const result = await collectDiscovery(
      createHorizonAdapter('social'),
      context((r) => {
        const params = new URLSearchParams(r.body);
        const page = Number(params.get('currentPage'));
        requests.push(Number(params.get('pageSize')));
        return horizonPage(page, pageSize, page === 1 ? pageSize : 1, pageSize + 1);
      }),
    );
    expect(requests).toEqual([100, pageSize]);
    expect(result.jobs).toHaveLength(pageSize + 1);
    expect(result.complete).toMatchObject({
      coverage: 'complete',
      diagnostics: { absenceReliable: true },
    });
  });
  it('地平线实习总数波动时只计入实收条目', async () => {
    const result = await collectDiscovery(
      createHorizonAdapter('intern'),
      context((r) => {
        const page = Number(new URLSearchParams(r.body).get('currentPage'));
        return horizonPage(page, 2, page === 1 ? 2 : 1, page === 1 ? 2 : 20, 12);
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

  it.each(['zero', 'overflow', 'changed', 'wrong-page'])('地平线拒绝异常分页 %s', async (mode) => {
    const ctx = context((r) => {
      const page = Number(new URLSearchParams(r.body).get('currentPage'));
      const size = mode === 'zero' ? 0 : mode === 'changed' && page === 2 ? 12 : 15;
      return horizonPage(
        mode === 'wrong-page' ? 2 : page,
        size,
        mode === 'overflow' ? 16 : page === 1 ? 15 : 1,
        30,
      );
    });
    await expect(collectDiscovery(createHorizonAdapter('social'), ctx)).rejects.toThrow();
  });

  /** 两个飞书分区共享职位 ID，补充入口保留自己的职位性质、详情地址和异常。 */
  function portalRows(momenta: boolean, second: boolean, mode: string): Record<string, unknown>[] {
    if (mode === 'empty') return [];
    if (!momenta)
      return second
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
    const campus = { id: '201', name: '正式', parent: { id: '2', name: '校招' } };
    return (second ? [campus, campus, null, f.feishu.recruit_type, campus] : [null]).map(
      (type, i) => {
        const id = String(90001 + i);
        const missing = !second
          ? mode === 'prefer-full-body'
          : i === 4
            ? mode === 'empty-body'
            : (i === 2 || i === 3) && mode === 'unrelated-empty-body';
        return {
          ...f.feishu,
          id,
          recruit_type: type,
          ...(missing ? { description: '', requirement: '' } : {}),
          detailUrl:
            'https://momenta.jobs.feishu.cn/' +
            (second ? 'intern' : 'campus') +
            '/position/' +
            id +
            '/detail',
        };
      },
    );
  }
  for (const momenta of [false, true]) {
    const key = momenta ? 'momenta.campus' : 'nio.intern';
    const modes = ['complete', 'partial', 'failure', 'empty'];
    if (momenta) modes.push('empty-body', 'unrelated-empty-body', 'prefer-full-body');
    it.each(modes)(key + ' 合并互补门户 %s', async (mode) => {
      const adapter = momenta ? createMomentaCampusAdapter() : createNioInternAdapter();
      const visited: string[] = [];
      const ctx = {
        ...context(() => null),
        config: adapter.configSchema.parse({}),
        ...(momenta ? { categoryIds: ['7103741628271692062'] } : {}),
        page: {
          snapshot: () => Promise.reject(new Error('意外快照')),
          collect: (request: SourcePageCollectionRequest) => {
            visited.push(request.url);
            if (momenta) expect(request.sourceKey).toBe(key);
            expect(request.minimumRequestIntervalMs).toBe(1000);
            const second = request.url.includes(momenta ? '/intern/' : '/index/');
            if (second && mode === 'failure') return Promise.reject(new Error('portal failed'));
            const partial = second && mode === 'partial';
            const records = portalRows(momenta, second, mode);
            return Promise.resolve({
              coverage: partial ? ('partial' as const) : ('complete' as const),
              diagnostics: { reason: partial ? 'maximum_pages_reached' : null, retryable: false },
              pages: [{ page: 1, url: request.url, total: records.length, records, capturedAt: 0 }],
            });
          },
        },
      };
      const result = collectDiscovery(adapter, ctx);
      if (mode === 'failure') await expect(result).rejects.toThrow('portal failed');
      else {
        const { jobs, complete } = await result;
        expect(jobs.map((j) => j.externalJobId)).toEqual(
          mode === 'empty' ? [] : momenta ? ['90001', '90002', '90005'] : ['90001', '90002'],
        );
        expect(complete).toMatchObject({
          pages: 2,
          coverage: mode === 'partial' ? 'partial' : 'complete',
          discoveredCount: jobs.length,
          diagnostics: { absenceReliable: mode !== 'partial' },
        });
        expect(jobs.filter((job) => job.skip).map((job) => job.externalJobId)).toEqual(
          mode === 'empty-body' ? ['90005'] : [],
        );
        for (const discovered of jobs) {
          if (discovered.skip) continue;
          const { job } = await adapter.normalize({ discovered, detail: null }, ctx);
          expect(job.recruitmentCategory).toBe(momenta ? 'campus' : 'internship');
          if (momenta)
            expect(job.detailUrl).toContain(
              job.externalJobId === '90001' && mode !== 'prefer-full-body'
                ? '/campus/'
                : '/intern/',
            );
          else if (job.externalJobId === '90002')
            expect(job.detailUrl).toContain('/index/position/90002/detail');
        }
      }
      expect(visited).toEqual(
        momenta
          ? [
              'https://momenta.jobs.feishu.cn/campus/position/list?functionCategory=7103741628271692062',
              'https://momenta.jobs.feishu.cn/intern/position/list',
            ]
          : [
              'https://nio.jobs.feishu.cn/campus/position/list',
              'https://nio.jobs.feishu.cn/index/position/list',
            ],
      );
    });
  }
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
});
