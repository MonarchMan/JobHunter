import {
  FetchSourceHttpClient,
  collectDiscovery,
  type SourceHttpClient,
} from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it } from 'vitest';
import {
  createTencentAdapter,
  createTencentInternAdapter,
  tencentCampusConfigSchema,
  tencentCampusDetailResponseSchema,
  tencentListResponseSchema,
  type TencentConfig,
  type TencentListJob,
} from '../../src/sources/index.js';
import {
  checkSource,
  createContext,
  expectAccessBlocked,
  sampleClient,
  readSample,
} from './offline-http.js';

const config: TencentConfig = { language: 'zh-cn', pageSize: 2 };
const [listPage1, listPage2, detailResponse] = await Promise.all([
  readSample('tencent/list-page-1.json'),
  readSample('tencent/list-page-2.json'),
  readSample('tencent/detail.json'),
]);

function fixtureHttp(overrides: { readonly secondPage?: unknown } = {}): SourceHttpClient {
  return sampleClient((request) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/Query')) {
      const page = url.searchParams.get('pageIndex');
      const body = page === '1' ? listPage1 : (overrides.secondPage ?? listPage2);
      return body;
    }
    if (url.pathname.endsWith('/ByPostId')) {
      return detailResponse;
    }
    throw new Error(`Unexpected fixture request: ${url.pathname}`);
  });
}

const context = createContext('tencent.social', config, fixtureHttp);

describe('Tencent source adapter contract', () => {
  const adapter = createTencentAdapter();
  const firstRaw = (): TencentListJob | undefined =>
    tencentListResponseSchema.parse(listPage1).Data.Posts[0];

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

  it('腾讯社招契约、详情链接和含实习字样的正式岗位', async () => {
    const { job, discovered, detail } = await checkSource(
      createTencentAdapter,
      context(),
      ['2046558434547101696', '2046558482223759360', '2046558500000000000'],
      { listPage1, listPage2, detailResponse },
      true,
    );
    expect(job).toMatchObject({
      title: 'AIGC 算法工程师',
      locations: ['深圳'],
      publishedAt: Date.UTC(2026, 7, 19),
    });

    expect(job.detailUrl).toBe(
      'https://careers.tencent.com/jobdesc.html?postId=2046558434547101696',
    );
    expect(job.applyUrl).toContain('https://careers.tencent.com/resume.html?');
    const raw = firstRaw();
    if (!raw) throw new Error('缺少腾讯样本');
    const socialRaw = { ...raw, Responsibility: raw.Responsibility + '\n指导实习生。' };
    const normalized = await adapter.normalize(
      { discovered: { ...discovered, raw: socialRaw }, detail },
      context(),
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

  it('preserves access-blocked classification and health diagnostics', () =>
    expectAccessBlocked(adapter, context));
});

describe('Tencent internship detail variants', () => {
  const discovered = {
    externalJobId: '1231829074692139076',
    sourceUrl: 'https://join.qq.com/post_detail.html?postid=1231829074692139076',
    raw: {
      postId: '1231829074692139076',
      positionTitle: '元宝—多模态搜索研究',
      positionFamily: 7,
      projectId: 20,
      projectName: '青云计划-实习生',
      recruitLabelName: '实习生 青云计划',
      workCities: '北京',
    },
  } as const;

  function qingyunResponse(topicDetail: string, topicRequirement: string): unknown {
    return {
      status: 0,
      data: {
        postId: discovered.externalJobId,
        title: discovered.raw.positionTitle,
        tidName: '青云课题',
        desc: '',
        request: '',
        topicDetail,
        topicRequirement,
        workCityList: ['北京'],
        projectName: discovered.raw.projectName,
        recruitLabelName: discovered.raw.recruitLabelName,
        internBonus: '',
      },
    };
  }

  const adapter = createTencentInternAdapter();
  const config = tencentCampusConfigSchema.parse({});
  const ctx = createContext('tencent.intern', config, () =>
    sampleClient(() => qingyunResponse('', '')),
  );
  it('腾讯直接传入静态子类编号，不再请求父类字典', async () => {
    for (const ids of [['75'], ['75', '76']]) {
      const bodies: unknown[] = [];

      const http = sampleClient((r) => {
        if (r.body) bodies.push(JSON.parse(r.body));
        expect(r.method).toBe('POST');
        const data = { count: 1, positionList: [discovered.raw] };

        return { status: 0, data };
      });
      await collectDiscovery(adapter.discover({ ...ctx(http), categoryIds: ids }));
      expect(bodies).toMatchObject([
        {
          positionFidList: ids,
          projectMappingIdList: [2, 104, 20],
          workCityList: [],
          recruitCityList: [],
          keyword: '',
        },
      ]);
    }
  });
  it('normalizes Qingyun topic fields when ordinary detail fields are empty', async () => {
    const detail = tencentCampusDetailResponseSchema.parse(
      qingyunResponse('课题背景与具体工作', '候选人课题要求'),
    ).data;
    const normalized = await adapter.normalize({ discovered, detail }, ctx());

    expect(normalized.job.description).toContain('课题背景与具体工作');
    expect(normalized.job.description).toContain('候选人课题要求');
    expect(normalized.provenance.description).toBe('$.data.topicDetail+$.data.topicRequirement');
  });

  it('青云课题缺少正文时保留解析字段诊断', async () => {
    await expect(adapter.fetchDetail?.(discovered, ctx())).rejects.toMatchObject({
      category: 'parse_changed',
      safeDiagnostic: expect.stringContaining('data.desc') as unknown,
    });
  });
});
