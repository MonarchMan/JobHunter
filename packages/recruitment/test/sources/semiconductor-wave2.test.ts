import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import type { DiscoveryEvent, DiscoverContext } from '@jobhunter/recruitment/source-contracts';
import { createMokaAdapter } from '../../src/sources/shared/moka/adapter.js';
import {
  parseMokaJob,
  parseMokaPage,
  validateMokaCollection,
} from '../../src/sources/shared/moka/protocol.js';
import {
  createMontageAdapter,
  parseMontageJobs,
} from '../../src/sources/companies/montage/adapter.js';
import { createJcetSocialAdapter } from '../../src/sources/companies/jcet/adapter.js';
import {
  parseJcetSapPage,
  parseJcetSapBody,
  jcetSapDetail,
} from '../../src/sources/companies/jcet/protocol.js';
import {
  mokaSemiconductorFixture as moka,
  montageSemiconductorFixture as montage,
  jcetSapBodyFixture,
} from '../fixtures/semiconductor.js';

/** 合成上下文不访问官网或用户数据库。 */
function context(): DiscoverContext<Record<string, never>> {
  return {
    companyId: parseId('018f0000-0000-7000-8000-000000000142', 'Company'),
    sourceId: parseId('018f0000-0000-7000-8000-000000000528', 'JobSource'),
    requestId: 'semiconductor-wave2-fixture',
    signal: new AbortController().signal,
    timeoutMs: 1000,
    cursor: null,
    config: {},
    http: {
      request: () => {
        throw new Error('Unexpected HTTP');
      },
    },
  };
}
describe('semiconductor wave two public contracts (SEM-007..010)', () => {
  it('strips JCET SAP private fields, checks pagination/body identity and preserves verified empty-body observations', async () => {
    const raw = {
      results: {
        options: { pagination: { currentPage: 1, pageSize: 150, totalCount: 2 } },
        postings: [
          {
            id: 90001,
            title: '合成研发',
            jobReqSecKey: 'private',
            otherValues: [[{ fieldId: 'location_obj', shortVal: '["地点",1,"江阴"]' }]],
          },
          { id: 90002, title: '合成空正文', otherValues: [] },
        ],
      },
    };
    const parsed = parseJcetSapPage(raw, 1);
    expect(parsed.records[0]).not.toHaveProperty('jobReqSecKey');
    expect(parsed.records[0]?.locations).toEqual(['江苏省·无锡市·江阴市']);
    expect(() => parseJcetSapPage(raw, 2)).toThrow('pagination');
    expect(parseJcetSapBody(jcetSapBodyFixture(), '90001')).toBe('主要职责\n开发平台');
    expect(parseJcetSapBody(jcetSapBodyFixture().replaceAll('h2', 'H2'), '90001')).toBe(
      '主要职责\n开发平台',
    );
    expect(parseJcetSapBody(jcetSapBodyFixture('90002', ''), '90002')).toBe('');
    expect(() => parseJcetSapBody(jcetSapBodyFixture('90002'), '90001')).toThrow('identity');
    expect(jcetSapDetail('90001')).not.toContain('_s.crb');
    const ctx: DiscoverContext<Record<string, never>> = {
      ...context(),
      page: {
        snapshot: () => {
          throw new Error('Unexpected snapshot');
        },
        collect: () =>
          Promise.resolve({
            coverage: 'complete',
            pages: [
              {
                page: 1,
                url: 'https://career15.sapsf.cn/',
                total: 2,
                records: parsed.records,
                capturedAt: 1,
              },
            ],
            diagnostics: {
              reason: null,
              retryable: false,
              absenceReliable: true,
              expectedCount: 2,
            },
          }),
      },
    };
    ctx.http.request = (r) => {
      const id = new URL(r.url).searchParams.get('career_job_req_id') ?? '';
      return Promise.resolve({
        status: 200,
        url: r.url,
        headers: new Headers(),
        body: jcetSapBodyFixture(id, id === '90001' ? '开发平台' : '') as never,
      });
    };
    const adapter = createJcetSocialAdapter();
    const events: DiscoveryEvent[] = [];
    for await (const e of adapter.discover(ctx)) events.push(e);
    expect(events[1]).toMatchObject({
      type: 'job',
      job: {
        externalJobId: '90002',
        skip: { reason: 'missing_official_body', recruitmentCategory: 'social' },
      },
    });
    expect(events.at(-1)).toMatchObject({
      discoveredCount: 2,
      coverage: 'complete',
      diagnostics: { reason: null, absenceReliable: true },
    });
  });
  it('classifies Moka by official commitment/project/hireMode rather than title and strips internal fields', () => {
    expect(parseMokaJob(moka, 'cambricon.intern', true)).toMatchObject({
      category: 'internship',
      description: '开发芯片平台\n\n具备相关能力',
      department: '合成实习项目',
    });
    expect(parseMokaJob(moka, 'cambricon.intern')).not.toHaveProperty('pipelineId');
    expect(parseMokaJob({ ...moka, locations: undefined }, 'cambricon.intern').locations).toEqual(
      [],
    );
    expect(
      parseMokaJob(
        { ...moka, locations: [{ provinceName: '北京市', cityName: '海淀区' }] },
        'cambricon.intern',
      ).locations,
    ).toEqual(['北京市·海淀区']);
    expect(
      parseMokaJob(
        {
          ...moka,
          commitment: undefined,
          projectFolder: { name: '正式校园招聘' },
          title: '名称含实习的合成岗位',
        },
        'cambricon.campus',
      ).category,
    ).toBe('campus');
    expect(
      parseMokaJob(
        { ...moka, commitment: undefined, projectFolder: undefined, hireMode: 1 },
        'cambricon.social',
      ).category,
    ).toBe('social');
    expect(() => parseMokaJob({ ...moka, orgId: 'other' }, 'cambricon.campus')).toThrow('company');
    expect(
      parseMokaJob({ ...moka, jobDescription: '<p></p>' }, 'cambricon.intern', true),
    ).toMatchObject({
      description: '',
      officialBodyChecked: true,
    });
    expect(() =>
      parseMokaPage({ jobStats: { orgId: 'other', total: 0 }, jobs: [] }, 'cambricon.campus'),
    ).toThrow('company');
  });
  it('validates original Moka pagination before channel filtering and never upgrades partial coverage', () => {
    const record = parseMokaJob(moka, 'cambricon.intern', true);
    const page = {
      page: 1,
      url: 'https://app.mokahr.com/',
      total: 1,
      records: [record],
      capturedAt: 1,
    };
    expect(
      validateMokaCollection({ coverage: 'complete', pages: [page] }).diagnostics.absenceReliable,
    ).toBe(true);
    expect(
      validateMokaCollection({ coverage: 'partial', pages: [page] }).diagnostics.absenceReliable,
    ).toBe(false);
    expect(
      validateMokaCollection({ coverage: 'complete', pages: [{ ...page, total: 2 }] }).diagnostics
        .absenceReliable,
    ).toBe(false);
    expect(
      validateMokaCollection({
        coverage: 'complete',
        pages: [{ ...page, records: [record, record] }],
      }).diagnostics.duplicateIds,
    ).toBe(1);
    expect(
      validateMokaCollection({ coverage: 'complete', pages: [{ ...page, page: 2 }] }).coverage,
    ).toBe('partial');
  });
  it('routes only officially classified Moka jobs into each channel and requires full bodies', async () => {
    const intern = parseMokaJob(moka, 'cambricon.intern', true);
    const campus = { ...intern, id: '018f0000-0000-4000-8000-000000009012', category: 'campus' };
    const ctx = {
      ...context(),
      page: {
        snapshot: () => {
          throw new Error('Unexpected snapshot');
        },
        collect: () =>
          Promise.resolve({
            coverage: 'complete' as const,
            pages: [
              {
                page: 1,
                url: 'https://app.mokahr.com/',
                total: 2,
                records: [intern, campus],
                capturedAt: 1,
              },
            ],
          }),
      },
    };
    for (const [key, category] of [
      ['cambricon.intern', 'internship'],
      ['cambricon.campus', 'campus'],
      ['hygon.campus', 'campus'],
    ] as const) {
      const adapter = createMokaAdapter(key);
      const events: DiscoveryEvent[] = [];
      for await (const event of adapter.discover(ctx)) events.push(event);
      const jobs = events.filter((e) => e.type === 'job');
      expect(jobs).toHaveLength(1);
      const job = jobs[0];
      if (!job) throw new Error('Missing synthetic job');
      const normalized = (await adapter.normalize({ discovered: job.job, detail: null }, ctx)).job;
      expect(normalized.recruitmentCategory).toBe(category);
      if (key === 'hygon.campus') {
        expect(job.job.externalJobId).toBe(campus.id);
        expect(normalized.detailUrl).toBe(
          `https://app.mokahr.com/campus-recruitment/hygon/169939#/job/${campus.id}`,
        );
      }
      expect(events.at(-1)).toMatchObject({
        coverage: 'complete',
        diagnostics: { absenceReliable: true, expectedCount: 1 },
      });
      expect(() =>
        adapter.normalize(
          {
            discovered: { ...job.job, raw: { ...(job.job.raw as object), description: '' } },
            detail: null,
          },
          ctx,
        ),
      ).toThrow('body');
    }
    const missing = createMokaAdapter('amec.social');
    await expect(async () => {
      for await (const event of missing.discover(context())) {
        expect(event).toBeDefined();
      }
    }).rejects.toThrow('anonymous');
    const empty = { ...intern, description: '', officialBodyChecked: true };
    ctx.page.collect = () =>
      Promise.resolve({
        coverage: 'complete' as const,
        pages: [
          { page: 1, url: 'https://app.mokahr.com/', total: 1, records: [empty], capturedAt: 1 },
        ],
      });
    const skipped: DiscoveryEvent[] = [];
    for await (const event of createMokaAdapter('cambricon.intern').discover(ctx))
      skipped.push(event);
    expect(skipped[0]).toMatchObject({
      type: 'job',
      job: {
        externalJobId: intern.id,
        skip: { reason: 'missing_official_body', recruitmentCategory: 'internship' },
      },
    });
    expect(skipped.at(-1)).toMatchObject({
      discoveredCount: 1,
      coverage: 'complete',
      diagnostics: { expectedCount: 1, reason: null, absenceReliable: true },
    });
  });
  it('只从已验证入口的列表编号生成职能证据，不用名称或其他字样猜测', () => {
    const job = { ...moka, orgId: 'amec', zhineng: { name: '研发', id: 31 } };
    const adapter = createMokaAdapter('amec.campus');
    expect(adapter.categoryId?.(parseMokaJob(job, 'amec.campus'))).toBe('31');
    expect(adapter.categoryId?.(parseMokaJob(job, 'amec.campus', true))).toBeNull();
    const other = { ...job, zhineng: { name: '其它' } };
    expect(adapter.categoryId?.(parseMokaJob(other, 'amec.campus'))).toBeNull();
    expect(createMokaAdapter('amec.social').categoryId).toBeTypeOf('function');
    expect(parseMokaJob(other, 'amec.intern').categoryId).toBe('0');
    expect(parseMokaJob(moka, 'cambricon.campus').categoryId).toBeUndefined();
    expect(
      parseMokaJob({ ...other, orgId: 'huahong' }, 'huahong.campus').categoryId,
    ).toBeUndefined();
  });
  it('keeps AMEC campus coverage independent of verified empty bodies and rejects unchecked ones', async () => {
    const adapter = createMokaAdapter('amec.campus');
    const job = { ...parseMokaJob(moka, 'cambricon.intern', true), category: 'campus' };
    const discover = async (
      page: number,
      officialBodyChecked: boolean,
    ): Promise<DiscoveryEvent[]> => {
      const records = [
        job,
        {
          ...job,
          id: '018f0000-0000-4000-8000-000000009013',
          description: '',
          officialBodyChecked,
        },
      ];
      const events: DiscoveryEvent[] = [];
      for await (const event of adapter.discover({
        ...context(),
        page: {
          snapshot: () => {
            throw new Error('Unexpected snapshot');
          },
          collect: () =>
            Promise.resolve({
              coverage: 'complete' as const,
              pages: [{ page, url: 'https://app.mokahr.com/', total: 2, records, capturedAt: 1 }],
            }),
        },
      }))
        events.push(event);
      return events;
    };
    const events = await discover(1, true);
    expect(events[1]).toMatchObject({
      type: 'job',
      job: { skip: { reason: 'missing_official_body', recruitmentCategory: 'campus' } },
    });
    expect(events.at(-1)).toMatchObject({
      coverage: 'complete',
      discoveredCount: 2,
      diagnostics: { reason: null, absenceReliable: true, expectedCount: 2 },
    });
    expect((await discover(2, true)).at(-1)).toMatchObject({
      coverage: 'partial',
      diagnostics: { reason: 'invalid_page_boundary', absenceReliable: false },
    });
    await expect(discover(1, false)).rejects.toThrow('no verified official detail');
  });
  it('parses the complete Montage arrays safely and rejects executable or malformed literal data', async () => {
    expect(parseMontageJobs(montage, 'social')).toHaveLength(1);
    expect(parseMontageJobs(montage, 'campus')).toEqual([]);
    for (const html of [
      montage.replace('id:901', 'id:computeId()'),
      montage.replace('5:[]', '6:[]'),
      montage.replace("desc:''", 'desc:window.secret'),
      '<script>noJobs()</script>',
    ])
      expect(() => parseMontageJobs(html, 'social')).toThrow();
    const adapter = createMontageAdapter('social');
    const ctx = context();
    ctx.http.request = (request) =>
      Promise.resolve({
        status: 200,
        url: request.url,
        headers: new Headers(),
        body: montage as never,
      });
    const events: DiscoveryEvent[] = [];
    for await (const e of adapter.discover(ctx)) events.push(e);
    const first = events[0];
    if (first?.type !== 'job') throw new Error('Missing synthetic Montage job');
    expect(
      (await adapter.normalize({ discovered: first.job, detail: null }, ctx)).job,
    ).toMatchObject({
      title: '合成研发工程师',
      locations: ['昆山', '上海'],
      recruitmentCategory: 'social',
    });
    const overseas = {
      ...first.job,
      raw: { ...(first.job.raw as object), addr: 'Santa Clara, CA, US' },
    };
    expect(
      (await adapter.normalize({ discovered: overseas, detail: null }, ctx)).job.locations,
    ).toEqual(['美国·Santa Clara, CA, US']);
    const empty: DiscoveryEvent[] = [];
    for await (const e of createMontageAdapter('campus').discover(ctx)) empty.push(e);
    expect(empty.at(-1)).toMatchObject({
      coverage: 'complete',
      discoveredCount: 0,
      diagnostics: { absenceReliable: true },
    });
  });
});
