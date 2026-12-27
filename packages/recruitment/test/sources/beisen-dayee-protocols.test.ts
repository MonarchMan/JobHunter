import { describe, expect, it } from 'vitest';
import {
  AdapterRegistry,
  type DiscoverContext,
  type SourceHttpRequest,
} from '@jobhunter/recruitment/source-contracts';
import {
  defineBeisenCompany,
  type BeisenPortalSource,
} from '../../src/sources/catalog/definitions/beisen.js';
import { createDayeeCompanyMember } from '../../src/sources/catalog/definitions/dayee.js';
import { companySourceMember as eve } from '../../src/sources/companies/eve/catalog.js';
import { companySourceMember as atl } from '../../src/sources/companies/atl/catalog.js';
import { createBeisenCompanyRuntime } from '../../src/sources/shared/beisen/runtime.js';
import { createDayeeRuntime } from '../../src/sources/shared/dayee/runtime.js';
import { companySourceMember as csc108 } from '../../src/sources/companies/csc108/catalog.js';
import { companySourceMember as guosen } from '../../src/sources/companies/guosen/catalog.js';
import { companySourceMember as cicc } from '../../src/sources/companies/cicc/catalog.js';
import { companySourceMember as sunwave } from '../../src/sources/companies/sunwave/catalog.js';
import { companySourceMember as xztechai } from '../../src/sources/companies/xztechai/catalog.js';
import { manufacturingFixtures } from '../fixtures/smart-manufacturing.js';
import { companySourceMember as centurygame } from '../../src/sources/companies/centurygame/catalog.js';
import { companySourceMember as bingchuan } from '../../src/sources/companies/bingchuan/catalog.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { bankingIndustryPackage } from '../../src/sources/catalog/industries/banking.js';
import { offlineSources } from './offline-http.js';

const company = { id: 901, slug: 'sample', name: '测试企业', aliases: [], industry: '测试' };
const campus: BeisenPortalSource = {
  id: 9001,
  channel: 'campus',
  host: 'school.example.org',
  route: 'campus',
  categories: ['2', '4'],
  portalId: 'sample',
};

describe('北森和大易的纯目录协议声明', () => {
  it('北森拒绝同一渠道对应多个门户，避免展示第一项而执行后一项', () => {
    const other = { ...campus, id: 9002, host: 'other.example.org' };
    for (const sources of [
      [campus, other],
      [other, campus],
    ]) {
      expect(() => defineBeisenCompany({ ...company, sources })).toThrow(/sample\.campus/);
    }
    const member = defineBeisenCompany({ ...company, sources: [campus] });
    expect(() =>
      createBeisenCompanyRuntime({
        ...member,
        protocol: { kind: 'beisen', portals: [campus, other] },
      }),
    ).toThrow(/Duplicate Beisen channel/);
  });

  it('北森单门户保留多类职位，运行时核对渠道、编号和入口', () => {
    const member = defineBeisenCompany({ ...company, sources: [campus] });
    expect(member.protocol.portals[0]?.categories).toEqual(['2', '4']);
    const registry = new AdapterRegistry();
    const runtime = createBeisenCompanyRuntime(member);
    for (const register of Object.values(runtime.adapters)) register(registry);
    expect(registry.keys()).toEqual(['sample.campus']);
    expect(registry.resolve('sample.campus', {}).metadata.canonicalEntryUrl).toBe(
      'https://school.example.org/campus/jobs',
    );
    for (const portals of [[], [{ ...campus, id: 9002 }], [{ ...campus, route: 'other' }]]) {
      expect(() =>
        createBeisenCompanyRuntime({ ...member, protocol: { kind: 'beisen', portals } }),
      ).toThrow(/sample\.campus/);
    }
  });

  it('大易同一渠道的附加分区必须使用独立的适配器键和来源 ID', () => {
    const part = { id: 9001, channel: 'social', type: 2, suite: 'SUabc123' } as const;
    expect(() =>
      createDayeeCompanyMember({ ...company, partitions: [part, { ...part, id: 9002 }] }),
    ).toThrow(/Duplicate adapter key: sample\.social/);
    expect(() =>
      createDayeeCompanyMember({ ...company, partitions: [part, { ...part, suffix: 'staff' }] }),
    ).toThrow(/Duplicate source ID/);
  });

  it('大易的社招和员工招聘分别绑定原始站点，组织条件不进入可编辑配置', () => {
    const runtime = createDayeeRuntime(eve);
    const registry = new AdapterRegistry();
    for (const register of Object.values(runtime.adapters)) register(registry);
    const social = eve.catalog.find((entry) => entry.channel.type === 'social');
    expect(social?.sources.map((source) => [source.adapterKey, source.id])).toEqual([
      ['eve.social', '018f0000-0000-7000-8000-000000000675'],
      ['eve.staff', '018f0000-0000-7000-8000-000000000676'],
    ]);
    const base = 'https://wecruit.hotjob.cn/SU630487ca0dcad45aa7768a79/pb/';
    expect(registry.resolve('eve.social', {}).metadata.canonicalEntryUrl).toBe(
      base + 'social.html',
    );
    expect(registry.resolve('eve.staff', {}).metadata.canonicalEntryUrl).toBe(
      base + 'overseas.html',
    );
    expect(atl.protocol).toMatchObject({
      kind: 'dayee',
      sites: { 'atl.intern': { type: 12, employer: { orgCode: '0/9' } } },
    });
    expect(atl.catalog.flatMap((row) => row.sources.map((s) => s.config))).toEqual([{}, {}, {}]);
  });

  it('拒绝协议类型不符、站点缺失、网址错配或多余站点', () => {
    const beisen = defineBeisenCompany({ ...company, sources: [campus] });
    expect(() => createDayeeRuntime(beisen)).toThrow(/Expected Dayee protocol/);
    expect(() => createBeisenCompanyRuntime(eve)).toThrow(/Expected Beisen protocol/);
    if (atl.protocol?.kind !== 'dayee') throw new Error('缺少大易协议');
    const original = atl.protocol.sites;
    const intern = original['atl.intern'];
    if (!intern) throw new Error('缺少大易实习分区');
    for (const sites of [
      {},
      { ...original, 'atl.intern': { ...intern, entryUrl: 'https://other.example.org/' } },
      { ...original, 'atl.extra': intern },
    ]) {
      expect(() => createDayeeRuntime({ ...atl, protocol: { kind: 'dayee', sites } })).toThrow(
        /Dayee site/,
      );
    }
  });
});

describe('北森实际分区与详情路由', () => {
  const runtime = createFirstPartySourceComposition();
  const { context, normalized } = offlineSources(runtime);
  it.each([
    ['h3c', 'campus', ['2', '4'], '4'],
    ['eoptolink', 'social', ['1', '4'], '4'],
    ['haige', 'campus', ['2', '5'], '5'],
    ['cudt', 'social', ['1', '6'], '6'],
    ['cicc', 'intern', ['3'], 'intern'],
    ['cicc', 'social', ['1'], 'social'],
  ] as const)(
    '%s.%s 合并本门户类别，保留专项详情地址',
    async (slug, channel, categories, route) => {
      const key = slug + '.' + channel;
      const row = { ...manufacturingFixtures.beisen, CategoryId: categories.at(-1) };
      const site = 'https://' + slug + '.zhiye.com/';
      const ctx = context(key, (request) => {
        const body = JSON.parse(request.body ?? '{}') as unknown;
        expect(body).toMatchObject({ Category: categories });
        if (slug === 'cicc')
          expect(body).toMatchObject({ PortalId: '1bb97a43-1bb9-42c2-b5c6-19ddc82c0cb9' });
        else expect(request.url).toBe(site + 'api/Jobad/GetJobAdPageList');
        return { Code: 200, Count: 1, Data: [row] };
      });
      if (slug === 'cicc')
        expect(runtime.registry.resolve(key, {}).metadata.canonicalEntryUrl).toBe(
          site + 'custom/' + (channel === 'intern' ? 'project' : 'social'),
        );
      expect(await normalized(key, ctx, false)).toMatchObject([
        {
          recruitmentCategory: channel === 'intern' ? 'internship' : channel,
          detailUrl: site + route + '/detail?jobAdId=' + row.Id,
        },
      ]);
    },
  );
  it('中信建投不将人才库视为职位，国信证券实习与校招分区独立', () => {
    expect(csc108.protocol.portals.map((portal) => portal.categories)).toEqual([['2'], ['1']]);
    const channels = guosen.protocol.portals.map(({ channel, categories }) => [
      channel,
      categories,
    ]);
    expect(channels).toEqual([
      ['intern', ['3']],
      ['campus', ['2']],
      ['social', ['1']],
    ]);
  });

  it('中金公司暑期实习和校招只有人工入口，项目实习仍有公开来源', () => {
    const [intern, campus] = cicc.catalog;
    expect(intern?.channel.links?.['summer-intern']?.url).toBe(
      'https://cicc.zhiye.com/custom/summer',
    );
    expect(campus?.channel.links?.['campus-jobs']?.url).toBe(
      'https://cicc.zhiye.com/custom/campus',
    );
    expect(campus?.sources).toEqual([]);
    expect(runtime.registry.keys().filter((key) => key.startsWith('cicc.'))).toEqual([
      'cicc.intern',
      'cicc.social',
    ]);
  });
  it('仅为官方实习分区开放实习渠道', () => {
    expect(sunwave.catalog.find(({ channel }) => channel.type === 'intern')?.sources).toEqual([]);
    expect(xztechai.protocol.portals.find(({ channel }) => channel === 'intern')).toMatchObject({
      route: 'intern',
      categories: ['3'],
    });
  });
  it('北森同一数字编码在点点互动代表精英校招，在冰川代表内部招聘', () => {
    const campus = centurygame.protocol.portals.find((portal) => portal.channel === 'campus');
    expect(campus).toMatchObject({
      categories: ['2', '4'],
      detailRouteByCategory: { '4': '4' },
    });
    const categories = bingchuan.protocol.portals.flatMap((portal) => portal.categories);
    expect(categories).toEqual(['3', '2', '1']);
  });
});

describe('大易银行分区', () => {
  const banking = createFirstPartySourceComposition([bankingIndustryPackage]);
  it('仅开放已核实的实习分区，信用卡中心使用独立招聘主体', () => {
    expect(banking.packages[0]?.enabledByDefault).toBe(false);
    expect(
      banking.registry
        .keys()
        .filter((key) => key.endsWith('.intern'))
        .sort(),
    ).toEqual([
      'cmbchina.intern',
      'ghbank.intern',
      'gzcb.intern',
      'icbc.intern',
      'smbccn.intern',
      'tzbank.intern',
      'webank.intern',
    ]);
    expect(banking.registry.resolve('citiccard.social', {}).metadata.company.name).toBe(
      '中信银行信用卡中心',
    );
  });

  it('校招按官网分区识别，保留真实发布机构并拒绝跨分区详情', async () => {
    const { adapter } = banking.registry.resolve('hxb.campus', {});
    const row = {
      postId: 'ab12',
      postName: '算法实习生',
      recruitType: 1,
      company: '合成银行科技公司',
      department: '研发中心',
      workPlaceStr: '北京市',
    };
    let detailType = 1;

    const { context: sourceContext, discover } = offlineSources(banking);
    const context = sourceContext('hxb.campus', (request) => {
      expect(request.url).toContain('/SU645b0d18bef57c0907e9fbc8?');
      const detail = request.url.includes('/listPositionDetail/');
      const params = new URLSearchParams(request.body);
      if (detail) expect(params.get('postId')).toBe('ab12');
      else expect(params.get('recruitType')).toBe('1');
      const data = detail
        ? { ...row, recruitType: detailType, workContent: '开发和测试算法。' }
        : { pageForm: { pageData: [row], currentPage: 1, pageSize: 12, dataCount: 1 } };

      return { state: '200', type: 'success', data };
    });
    const { jobs } = await discover('hxb.campus', context);
    const discovered = jobs[0];
    if (!discovered || !adapter.fetchDetail) throw new Error('缺少校招样本或详情读取器');
    const detail = await adapter.fetchDetail(discovered, context);
    const { job } = await adapter.normalize({ discovered, detail }, context);
    expect(job).toMatchObject({
      recruitmentCategory: 'campus',
      department: '合成银行科技公司 / 研发中心',
      title: '算法实习生',
    });
    detailType = 2;
    await expect(adapter.fetchDetail(discovered, context)).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });
});

describe('传音北森分区及兼职岗位', () => {
  const runtime = createFirstPartySourceComposition();
  const { registry } = runtime;
  const offline = offlineSources(runtime);
  /** 模拟传音北森返回，复用相同标题验证招聘类别、兼职性质和职类编码彼此独立。 */
  function context(
    channel: string,
    categories: readonly string[],
    requests: SourceHttpRequest[],
  ): DiscoverContext<unknown> {
    const data = categories.map((CategoryId) => ({
      ...manufacturingFixtures.beisen,
      Id: '00000000-0000-4000-8000-00000000000' + CategoryId,
      JobAdName: '算法工程师',
      CategoryId,
      ClassificationOne: CategoryId === '6' ? null : '算法类',
      Kind: CategoryId === '6' ? '兼职' : CategoryId === '3' ? '实习' : '全职',
    }));
    return offline.context('transsion.' + channel, (request) => {
      requests.push(request);
      return { Code: 200, Count: data.length, Data: data };
    });
  }
  it.each([
    ['intern', ['3'], ['intern'], 'internship'],
    ['campus', ['2', '4', '5', '6'], ['campus', '4', '5', '6'], 'campus'],
    ['social', ['1'], ['social'], 'social'],
  ] as const)('%s 校验招聘分区和详情地址', async (channel, ids, routes, category) => {
    const { adapter } = registry.resolve('transsion.' + channel, {});
    const requests: SourceHttpRequest[] = [];
    const ctx = context(channel, ids, requests);
    const jobs = [];
    for await (const event of adapter.discover(ctx)) {
      if (event.type !== 'job') continue;
      const { job } = await adapter.normalize({ discovered: event.job, detail: null }, ctx);
      expect(job.recruitmentCategory).toBe(category);
      expect(job.jobFamily).toBe('研发');
      const direction = job.employmentType === '兼职' ? null : '算法类';
      expect(adapter.categoryId?.(event.job.raw)).toBe(direction);
      jobs.push(job.detailUrl);
    }
    expect(jobs).toEqual(
      routes.map(
        (route, index) =>
          `https://transsion.zhiye.com/${route}/detail?jobAdId=00000000-0000-4000-8000-00000000000${String(ids[index])}`,
      ),
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://transsion.zhiye.com/api/Jobad/GetJobAdPageList');
    const request: unknown = JSON.parse(requests[0]?.body ?? '{}');
    expect(request).toMatchObject({
      Category: ids,
      PortalId: '3be012d3-6898-43a5-8385-e8b221de15f6',
    });
    expect(request).toHaveProperty('DisplayFields', expect.arrayContaining(['ClassificationOne']));
  });

  it('校招响应混入实习分区时拒绝确认覆盖', async () => {
    const { adapter } = registry.resolve('transsion.campus', {});
    const events = adapter.discover(context('campus', ['3'], []));
    await expect(events[Symbol.asyncIterator]().next()).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });
});
