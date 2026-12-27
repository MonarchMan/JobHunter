import { describe, expect, it } from 'vitest';
import type { DiscoveryEvent, DiscoverContext } from '@jobhunter/recruitment/source-contracts';
import {
  offlineSources,
  sampleClient,
  samplePage,
  readEvents,
  readDiscovery,
} from './offline-http.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { semiconductorIndustryPackage } from '../../src/sources/catalog/industries/semiconductor.js';
import {
  parseSmicDetail,
  parseSmicInternRedirect,
  parseSmicList,
} from '../../src/sources/companies/smic/protocol.js';
import { smicDetailFixture, smicListFixture, ymtcFixture } from '../fixtures/semiconductor.js';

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

const runtime = createFirstPartySourceComposition([semiconductorIndustryPackage]);

const { context, discover } = offlineSources(runtime);
describe('semiconductor official source contracts (SEM-001..006)', () => {
  it('retains the verified Hygon campus entry', () => {
    expect(runtime.catalog.find((entry) => entry.channel.slug === 'hygon-campus')).toMatchObject({
      channel: { enabledByDefault: true },
      sources: [
        {
          adapterKey: 'hygon.campus',
          baseUrl: 'https://app.mokahr.com/campus-recruitment/hygon/169939#/jobs',
          recruitmentType: 'campus',
        },
      ],
    });
    expect(runtime.catalog.find((entry) => entry.channel.slug === 'hygon-intern')).toMatchObject({
      channel: { enabledByDefault: false },
      sources: [],
    });
  });

  it('follows all explicit HTML pages and does not treat commented demonstration rows as jobs', async () => {
    const visited: number[] = [];
    const ctx = context('smic.campus', (request) => {
      expect(request.responseType).toBe('text');
      expect(request.allowedHosts).toEqual(['smics.zhiye.com']);
      const page = Number(new URL(request.url).searchParams.get('PageIndex'));
      visited.push(page);
      return smicListFixture('campus', page, 2, [String(90000 + page)]);
    });
    const result = await discover('smic.campus', ctx);
    expect(visited).toEqual([1, 2]);
    expect(result.jobs.map((job) => job.externalJobId)).toEqual(['90001', '90002']);
    expect(result.complete).toMatchObject({
      coverage: 'complete',
      pages: 2,
      diagnostics: { absenceReliable: true, reason: null },
    });
  });

  it('keeps sampled or duplicate pages from reporting reliable absence', async () => {
    for (const sampled of [true, false]) {
      const ctx = context(
        'smic.social',
        (request) =>
          smicListFixture('social', Number(new URL(request.url).searchParams.get('PageIndex')), 2, [
            '90001',
          ]),
        sampled ? { maximumPages: 1 } : {},
      );
      const result = await discover('smic.social', ctx);
      expect(result.complete).toMatchObject({
        coverage: sampled ? 'partial' : 'complete',
        diagnostics: {
          absenceReliable: false,
          reason: sampled ? 'maximum_pages_reached' : null,
        },
      });
    }
  });

  it('rejects wrong current pages, foreign links, missing pagers and missing list structures', () => {
    const html = smicListFixture('campus', 1, 2);
    for (const altered of [
      html.replace('class="now" href="#">1', 'class="now" href="#">2'),
      html.replace('/campus/?PageIndex=2', 'https://other.test/campus/?PageIndex=2'),
      html.replace('class="page pt50"', 'class="changed"'),
      '<title>Not Found</title>',
    ])
      expect(() => parseSmicList(altered, 'campus', 1)).toThrow();
  });

  it('requires matching detail identity and full official body while retaining locations and education', () => {
    const html = smicDetailFixture();
    const detail = parseSmicDetail(html, 'campus', '90001');
    expect(detail).toMatchObject({
      locations: ['上海市', '北京市'],
      educationText: '硕士',
      recruitmentCategory: 'campus',
    });
    expect(detail.description).toContain('开发平台\n维护系统');
    expect(detail.description).not.toContain('无关申请条款');
    expect(() => parseSmicDetail(html, 'campus', '90002')).toThrow('identity');
    expect(() =>
      parseSmicDetail(
        html.replace(/<div class="xqm">[^]*?<\/div>/gu, '<div class="xqm"></div>'),
        'campus',
        '90001',
      ),
    ).toThrow('body');
  });

  it('reads the explicit internship category and follows only its declared on-site detail without executing scripts', async () => {
    const redirect = `<input id="v" value="实习生招聘"><script>window.location.href="/overseasxq?jobId="+90001;</script>`;
    const urls: string[] = [];
    const ctx = context('smic.intern', (request) => {
      urls.push(request.url);
      return request.url.includes('/zpdetail/')
        ? redirect
        : request.url.includes('/overseasxq')
          ? smicDetailFixture('90001', '实习')
          : smicListFixture('intern');
    });
    const { jobs } = await discover('smic.intern', ctx);
    const job = jobs[0];
    if (!job) throw new Error('Missing synthetic internship');
    const adapter = runtime.registry.resolve('smic.intern', {}).adapter;
    if (!adapter.fetchDetail) throw new Error('Missing required detail operation');
    const detail = await adapter.fetchDetail(job, ctx);
    expect((await adapter.normalize({ discovered: job, detail }, ctx)).job).toMatchObject({
      recruitmentCategory: 'internship',
      detailUrl: 'https://smics.zhiye.com/zpdetail/90001',
    });
    expect(urls).toEqual([
      'https://smics.zhiye.com/intern?PageIndex=1',
      'https://smics.zhiye.com/zpdetail/90001',
      'https://smics.zhiye.com/overseasxq?jobId=90001',
    ]);
    expect(() =>
      parseSmicInternRedirect(redirect.replace('实习生招聘', '校园招聘'), '90001'),
    ).toThrow('category');
    expect(() => parseSmicInternRedirect(redirect, '90002')).toThrow('identity');
    expect(() =>
      parseSmicInternRedirect(redirect.replace('/overseasxq', 'https://other.test/xq'), '90001'),
    ).toThrow();
  });

  it('accepts official partitions with unknown employment and reads English internship metadata', () => {
    expect(parseSmicDetail(smicDetailFixture('90001', ''), 'campus', '90001')).toMatchObject({
      recruitmentCategory: 'campus',
      employmentType: null,
    });
    const english = smicDetailFixture('90001', '实习')
      .replace('工作类型：', 'Job type: ')
      .replace('职位学历：', 'Education: ')
      .replace('工作地点：', 'Location: ')
      .replace('职位类别：', 'Job category: ');
    expect(parseSmicDetail(english, 'intern', '90001')).toMatchObject({
      recruitmentCategory: 'internship',
      employmentType: '实习',
      locations: ['上海市', '北京市'],
      educationText: '硕士',
    });
    expect(() => parseSmicDetail(smicDetailFixture(), 'intern', '90001')).toThrow('category');
    expect(() => parseSmicDetail(smicDetailFixture('90001', ''), 'intern', '90001')).toThrow(
      'category',
    );
  });

  it('follows a historical social template only when the official detail still confirms internship', async () => {
    const ctx = context('smic.intern', (request) =>
      request.url.includes('/zpdetail/')
        ? '<input id="v" value="社会招聘"><script>window.location.href="/socialxq?jobId="+90001;</script>'
        : smicDetailFixture('90001', '实习'),
    );
    const adapter = runtime.registry.resolve('smic.intern', {}).adapter;
    if (!adapter.fetchDetail) throw new Error('Missing required detail operation');
    const detail = await adapter.fetchDetail(
      { externalJobId: '90001', sourceUrl: 'https://smics.zhiye.com/zpdetail/90001', raw: {} },
      ctx,
    );
    expect(detail).toMatchObject({ recruitmentCategory: 'internship', employmentType: '实习' });
    const wrong = context('smic.intern', (request) =>
      request.url.includes('/zpdetail/')
        ? '<input id="v" value="社会招聘"><script>window.location.href="/socialxq?jobId="+90001;</script>'
        : smicDetailFixture(),
    );
    await expect(
      adapter.fetchDetail(
        { externalJobId: '90001', sourceUrl: 'https://smics.zhiye.com/zpdetail/90001', raw: {} },
        wrong,
      ),
    ).rejects.toThrow('category');
  });

  it('preserves explicit internship employment even when the official listing belongs to social recruitment', async () => {
    const adapter = runtime.registry.resolve('smic.social', {}).adapter;
    const ctx = context('smic.social', () => smicDetailFixture('90001', '实习'));
    if (!adapter.fetchDetail) throw new Error('Missing required detail operation');
    const job = {
      externalJobId: '90001',
      sourceUrl: 'https://smics.zhiye.com/socialxq?jobId=90001',
      raw: {},
    };
    const detail = await adapter.fetchDetail(job, ctx);
    const normalized = await adapter.normalize({ discovered: job, detail }, ctx);
    expect(normalized.job).toMatchObject({
      recruitmentCategory: 'internship',
      employmentType: '实习',
      detailUrl: job.sourceUrl,
    });
    expect(normalized.provenance.recruitmentCategory).toContain('优先于列表分区');
    expect(adapter.metadata.capabilities.transport).toBe('html');
  });

  it.each([
    ['intern', '3'],
    ['campus', '2'],
    ['social', '1'],
  ])('ymtc.%s 按北森类别读取，允许实习分类为空', async (channel, categoryId) => {
    const key = 'ymtc.' + channel;
    const ctx = context(key, (request) => {
      expect(new URL(request.url).hostname).toBe('ymtc.zhiye.com');
      expect(JSON.parse(request.body ?? '{}')).toMatchObject({
        Category: [categoryId],
        PageIndex: 0,
      });
      const data = channel === 'intern' ? [] : [{ ...ymtcFixture, CategoryId: categoryId }];
      return { Code: 200, Count: data.length, Data: data };
    });
    const { complete, jobs } = await discover(key, ctx);
    expect(complete).toMatchObject({
      coverage: 'complete',
      diagnostics: { absenceReliable: true },
    });
    expect(jobs).toHaveLength(channel === 'intern' ? 0 : 1);
    for (const discovered of jobs) {
      const { adapter } = runtime.registry.resolve(key, {});
      expect(
        (await adapter.normalize({ discovered, detail: null }, ctx)).job.recruitmentCategory,
      ).toBe(channel);
    }
  });
});

/** 未声明的请求立即报错，不能访问真实门户。 */
function emptyContext(): DiscoverContext<Record<string, never>> {
  return { ...context('cambricon.intern'), config: {} };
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

    const ctx = {
      ...emptyContext(),
      page: samplePage(() => parsed.records, {
        diagnostics: { reason: null, retryable: false, absenceReliable: true, expectedCount: 2 },
      }),
      http: sampleClient((request) => {
        const id = new URL(request.url).searchParams.get('career_job_req_id') ?? '';
        return jcetSapBodyFixture(id, id === '90001' ? '开发平台' : '');
      }, 'text/html'),
    };
    const events = await readEvents(createJcetSocialAdapter().discover(ctx));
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
  it.each([
    ['2026-12-18T11:20:48', Date.parse('2026-12-18T03:20:48Z')],
    ['2026-12-18T11:20:48+05:00', Date.parse('2026-12-18T06:20:48Z')],
    ['2026-12-18T11:20:48Z', Date.parse('2026-12-18T11:20:48Z')],
    ['2026-02-29T11:20:48', null],
    ['2026-02-29T11:20:48Z', null],
    [undefined, null],
    [123, null],
  ])('Moka 仅使用明确的官网发布时间，忽略创建及更新时间 %s', async (publishedAt, expected) => {
    const job = parseMokaJob(
      {
        ...moka,
        publishedAt,
        createdAt: '2026-12-16T08:00:00',
        updatedAt: '2026-12-20T08:00:00',
      },
      'cambricon.intern',
    );
    const adapter = createMokaAdapter('cambricon.intern');
    const ctx = { ...emptyContext(), page: samplePage(() => [job]) };
    const [discovered] = (await readDiscovery(adapter, ctx)).jobs;
    if (!discovered) throw new Error('缺少测试职位');
    const normalized = (await adapter.normalize({ discovered, detail: null }, ctx)).job;
    expect(normalized.publishedAt).toBe(expected);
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

    const ctx = { ...emptyContext(), page: samplePage(() => [intern, campus]) };
    for (const [key, category] of [
      ['cambricon.intern', 'internship'],
      ['cambricon.campus', 'campus'],
      ['hygon.campus', 'campus'],
    ] as const) {
      const adapter = createMokaAdapter(key);

      const { jobs, complete } = await readDiscovery(adapter, ctx);
      expect(jobs).toHaveLength(1);
      const job = jobs[0];
      if (!job) throw new Error('Missing synthetic job');
      const normalized = (await adapter.normalize({ discovered: job, detail: null }, ctx)).job;
      expect(normalized.recruitmentCategory).toBe(category);
      if (key === 'hygon.campus') {
        expect(job.externalJobId).toBe(campus.id);
        expect(normalized.detailUrl).toBe(
          `https://app.mokahr.com/campus-recruitment/hygon/169939#/job/${campus.id}`,
        );
      }
      expect(complete).toMatchObject({
        coverage: 'complete',
        diagnostics: { absenceReliable: true, expectedCount: 1 },
      });
      expect(() =>
        adapter.normalize(
          {
            discovered: { ...job, raw: { ...(job.raw as object), description: '' } },
            detail: null,
          },
          ctx,
        ),
      ).toThrow('body');
    }

    const missing = createMokaAdapter('amec.social');
    await expect(readDiscovery(missing, emptyContext())).rejects.toThrow('anonymous');
    const empty = { ...intern, description: '', officialBodyChecked: true };
    const skipped = await readDiscovery(createMokaAdapter('cambricon.intern'), {
      ...emptyContext(),
      page: samplePage(() => [empty]),
    });
    expect(skipped.jobs).toMatchObject([
      {
        externalJobId: intern.id,
        skip: { reason: 'missing_official_body', recruitmentCategory: 'internship' },
      },
    ]);
    expect(skipped.complete).toMatchObject({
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
      return readEvents(
        adapter.discover({ ...emptyContext(), page: samplePage(() => records, { page }) }),
      );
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

    const ctx = { ...emptyContext(), http: sampleClient(() => montage, 'text/html') };
    const {
      jobs: [first],
    } = await readDiscovery(adapter, ctx);
    if (!first) throw new Error('Missing synthetic Montage job');
    expect((await adapter.normalize({ discovered: first, detail: null }, ctx)).job).toMatchObject({
      title: '合成研发工程师',
      locations: ['昆山', '上海'],
      recruitmentCategory: 'social',
    });
    const overseas = {
      ...first,
      raw: { ...(first.raw as object), addr: 'Santa Clara, CA, US' },
    };
    expect(
      (await adapter.normalize({ discovered: overseas, detail: null }, ctx)).job.locations,
    ).toEqual(['美国·Santa Clara, CA, US']);

    const empty = await readDiscovery(createMontageAdapter('campus'), ctx);
    expect(empty.complete).toMatchObject({
      coverage: 'complete',
      discoveredCount: 0,
      diagnostics: { absenceReliable: true },
    });
  });
});
