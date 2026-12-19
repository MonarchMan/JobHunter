import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import type {
  DiscoveryEvent,
  DiscoveredJob,
  DiscoverContext,
  SourceHttpRequest,
  SourceHttpResponse,
} from '@jobhunter/recruitment/source-contracts';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { semiconductorIndustryPackage } from '../../src/sources/catalog/industries/semiconductor.js';
import { firstPartyIndustryPackages } from '../../src/sources/catalog/industry-packages.js';
import {
  parseSmicDetail,
  parseSmicInternRedirect,
  parseSmicList,
} from '../../src/sources/companies/smic/protocol.js';
import { composePluginMedia } from '../../src/extensions/media.js';
import { smicDetailFixture, smicListFixture, ymtcFixture } from '../fixtures/semiconductor.js';

const runtime = createFirstPartySourceComposition([semiconductorIndustryPackage]);

/** 使用真实注册与合成响应校验请求边界，不访问官网或用户数据库。 */
function context(
  key: string,
  reply: (request: SourceHttpRequest) => unknown,
  config = {},
): DiscoverContext<unknown> {
  return {
    companyId: parseId('018f0000-0000-7000-8000-000000000133', 'Company'),
    sourceId: parseId('018f0000-0000-7000-8000-000000000501', 'JobSource'),
    requestId: 'semiconductor-fixture',
    signal: new AbortController().signal,
    timeoutMs: 1000,
    cursor: null,
    config: runtime.registry.resolve(key, config).config,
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

/** 消费到完成事件，让末页、去重和覆盖诊断共同参与断言。 */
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

describe('semiconductor official source contracts (SEM-001..006)', () => {
  it('composes ten companies with verified sources and shares local logos with company aliases', () => {
    expect(firstPartyIndustryPackages.find((p) => p.key === 'semiconductor')?.industry).toBe(
      '半导体',
    );
    expect(runtime.catalog).toHaveLength(30);
    expect(runtime.registry.keys()).toHaveLength(24);
    const sources = runtime.catalog.flatMap((entry) => entry.sources);
    expect(sources.filter((source) => source.supportStatus === 'blocked')).toEqual([
      expect.objectContaining({ adapterKey: 'jcet.campus', enabledByDefault: false }),
    ]);
    expect(runtime.registry.keys()).not.toContain('jcet.campus');
    expect(
      runtime.catalog.every(
        (entry) =>
          entry.channel.enabledByDefault ===
          entry.sources.some((source) => source.enabledByDefault),
      ),
    ).toBe(true);
    expect(runtime.registry.keys()).toEqual(
      expect.arrayContaining([
        'smic.campus',
        'smic.intern',
        'smic.social',
        'ymtc.campus',
        'ymtc.intern',
        'ymtc.social',
        'huahong.campus',
        'amec.intern',
        'amec.campus',
        'amec.social',
        'jcet.social',
        'unisoc.intern',
        'unisoc.campus',
        'unisoc.social',
        'omnivision.intern',
        'omnivision.campus',
        'omnivision.social',
        'montage.campus',
        'montage.social',
        'hygon.campus',
        'hygon.social',
        'cambricon.intern',
        'cambricon.campus',
        'cambricon.social',
      ]),
    );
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
    const media = composePluginMedia([semiconductorIndustryPackage]);
    expect(media.companyLogos.SMIC).toBe(media.companyLogos['中芯国际']);
    expect(media.companyLogos.YMTC).toBe(media.companyLogos['长江存储']);
    expect(media.files.get('industry.semiconductor')).toContain('/semiconductor/media/chip.svg');
    for (const member of semiconductorIndustryPackage.companies) {
      const company = member.catalog[0]?.company;
      if (!company) throw new Error('Missing semiconductor company');
      expect(media.files.has(`company.${company.slug}`)).toBe(true);
      for (const alias of company.aliases)
        expect(media.companyLogos[alias]).toBe(media.companyLogos[company.name]);
    }
    for (const entry of runtime.catalog.filter((e) => e.sources.length === 0)) {
      expect(entry.channel.enabledByDefault).toBe(false);
      expect(entry.channel.supportNote).toBeTruthy();
    }
    for (const key of runtime.registry.keys())
      expect(runtime.registry.resolve(key, {}).metadata.defaultRateLimit).toEqual({
        requestsPerMinute: 60,
        burst: 1,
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

  it('uses official Beisen category IDs for each YMTC channel and permits a verified empty category', async () => {
    for (const channel of ['intern', 'campus', 'social'] as const) {
      const key = `ymtc.${channel}`;
      const categoryId = channel === 'intern' ? '3' : channel === 'campus' ? '2' : '1';
      const ctx = context(key, (request) => {
        expect(new URL(request.url).hostname).toBe('ymtc.zhiye.com');
        expect(JSON.parse(request.body ?? '{}')).toMatchObject({
          Category: [categoryId],
          PageIndex: 0,
        });
        return {
          Code: 200,
          Count: channel === 'intern' ? 0 : 1,
          Data: channel === 'intern' ? [] : [{ ...ymtcFixture, CategoryId: categoryId }],
        };
      });
      const result = await discover(key, ctx);
      expect(result.complete).toMatchObject({
        coverage: 'complete',
        diagnostics: { absenceReliable: true },
      });
      const job = result.jobs[0];
      if (channel === 'intern') {
        expect(result.jobs).toHaveLength(0);
        continue;
      }
      if (!job) throw new Error('Missing synthetic YMTC job');
      expect(
        (
          await runtime.registry
            .resolve(key, {})
            .adapter.normalize({ discovered: job, detail: null }, ctx)
        ).job.recruitmentCategory,
      ).toBe(channel);
    }
    await expect(
      discover(
        'ymtc.campus',
        context('ymtc.campus', () => ({
          Code: 200,
          Count: 1,
          Data: [{ ...ymtcFixture, CategoryId: '1' }],
        })),
      ),
    ).rejects.toThrow('category');
    await expect(
      discover(
        'ymtc.campus',
        context('ymtc.campus', () => ({ Code: 500, Count: 0, Data: [] })),
      ),
    ).rejects.toThrow();
  });
});
