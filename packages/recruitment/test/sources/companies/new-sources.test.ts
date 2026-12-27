import {
  collectDiscovery,
  type DiscoverContext,
  type SourceHttpRequest,
  type SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';
import {
  checkSource,
  readDiscovery,
  readSample as fixture,
  sampleClient,
  offlineSources,
} from '../offline-http.js';
import { describe, expect, it } from 'vitest';
import {
  createNeteaseAdapter,
  createOppoCampusAdapter,
  createVivoCampusAdapter,
  createXiaomiCampusAdapter,
  createXiaomiInternAdapter,
  createXiaomiSocialAdapter,
  neteaseConfigSchema,
  oppoInternConfigSchema,
  vivoCampusConfigSchema,
  xiaomiInternConfigSchema,
} from '../../../src/sources/index.js';
import type { oppoInternListSchema } from '../../../src/sources/index.js';
import { createFirstPartySourceComposition } from '../../../src/sources/catalog/default-runtime.js';

const runtime = createFirstPartySourceComposition();
const { registry } = runtime;
const sources = offlineSources(runtime);
/** 仅替换传输层，分区和正文解析走真实适配器。 */
function context<C>(key: string, config: C, body: unknown): DiscoverContext<C> {
  return { ...sources.context(key, () => body), config };
}

describe('new official source adapters', () => {
  it('按各入口协议传递分类并保留原始项目和城市范围', async () => {
    // 在请求边界结束采集，直接断言生产适配器发出的参数。
    const capture = async (
      key: string,
      categoryIds: string[],
    ): Promise<{ body: unknown; url: URL }> => {
      const { adapter } = registry.resolve(key, {});
      const requests: SourceHttpRequest[] = [];

      const ctx = {
        ...sources.context(key, (request) => {
          requests.push(request);
          throw new Error('Captured request');
        }),
        categoryIds,
      };
      await expect(collectDiscovery(adapter.discover(ctx))).rejects.toThrow();
      const [request] = requests;
      if (!request) throw Error(key);
      return { body: JSON.parse(request.body ?? '{}') as unknown, url: new URL(request.url) };
    };
    const ids = ['A', 'B'];
    for (const key of ['oppo.intern', 'oppo.campus']) {
      expect((await capture(key, ids)).body).toMatchObject({
        positionTypeList: ids,
        projectList:
          key === 'oppo.intern' ? [{ projectId: 29 }] : [{ projectId: 30 }, { projectId: 31 }],
        workCityCodeList: [],
      });
    }
    expect((await capture('oppo.social', ids)).body).toMatchObject({
      jobTypeList: ids,
      recruitTypeList: ['SOCIAL-RECRUITMENT'],
      workCityCodeList: [],
    });
    expect((await capture('vivo.social', ids)).body).toMatchObject({
      job_category_id_list: ids,
      city_code_list: [],
    });
    for (const key of ['xiaohongshu.intern', 'xiaohongshu.campus', 'xiaohongshu.social']) {
      expect((await capture(key, ['rd'])).body).toMatchObject({ direction: 'rd' });
      expect((await capture(key, ids)).body).not.toHaveProperty('direction');
    }
    expect((await capture('didi.social', ['24'])).url.searchParams.get('jobType')).toBe('24');
    expect((await capture('huawei.social', ['J26'])).url.searchParams.get('jobFamilyCode')).toBe(
      'J26',
    );
  });

  it.each([
    [
      'xiaomi.intern',
      'xiaomi/intern',
      3,
      ['7559917443185379634', '7559917443185379635'],
      { recruitmentCategory: 'internship', locations: ['北京'] },
      '',
    ],
    [
      'vivo.social',
      'vivo/social',
      3,
      ['M2087541405486350338', 'M2077966807372054530'],
      { recruitmentCategory: 'social', experienceText: '5年及以上' },
      '/job-detail?',
    ],
    [
      'vivo.intern',
      'vivo/campus',
      2,
      ['33572111-23f9-49bf-a0df-70f0e841ee51'],
      { recruitmentCategory: 'internship', locations: ['广东省·深圳市'], employmentType: '实习' },
      '/intern/detail?jobAdId=',
    ],
    [
      'oppo.intern',
      'oppo/intern',
      3,
      ['1599', '1680'],
      { recruitmentCategory: 'internship', employmentType: '实习生' },
      '/campus/post/1599?recruitType=Intern',
    ],
    ['netease.social', 'netease/mixed', 3, ['60001'], { recruitmentCategory: 'social' }, ''],
    ['netease.intern', 'netease/mixed', 3, ['53708'], { recruitmentCategory: 'internship' }, ''],
  ] as const)(
    '%s 官网内联正文、稳定 ID 和独立分区',
    async (key, dir, pageSize, ids, expected, link) => {
      const body = await fixture(dir + '/page-1.json');
      const ctx = sources.context(key, () => body, { pageSize });
      const { job, discovered } = await checkSource(
        () => registry.resolve(key, { pageSize }).adapter,
        ctx,
        ids,
        body,
      );
      expect(job).toMatchObject(expected);
      if (link) expect(discovered.sourceUrl).toContain(link);
      if (key === 'vivo.social')
        expect(discovered.sourceUrl).toContain('_irjid=M2087541405486350338');
    },
  );

  it('360 社招只走匿名浏览器 JSON 入口', async () => {
    const key = 'qihoo360.social';
    const collection = (await fixture('qihoo360/social/collection.json')) as SourcePageCollection;
    const ctx = {
      ...sources.context(key),
      page: {
        snapshot: () => Promise.reject(new Error('意外快照')),
        collect: () => Promise.resolve(collection),
      },
    };
    await checkSource(
      () => registry.resolve(key, {}).adapter,
      ctx,
      ['6a0d033efd5a462f18dd7632', '6a0d033efd5a462f18dd7633'],
      collection,
    );
  });

  it('maps vivo campus records to the campus channel', async () => {
    const body = (await fixture('vivo/campus/page-1.json')) as {
      Data: Record<string, unknown>[];
    };
    const campusBody = {
      ...body,
      Data: body.Data.map((job) => ({
        ...job,
        Category: '应届生招聘',
        CategoryId: '2',
        JobAdName: '影像算法工程师',
      })),
    };
    const adapter = createVivoCampusAdapter();
    const config = vivoCampusConfigSchema.parse({ pageSize: 2 });
    const ctx = context(adapter.metadata.key, config, campusBody);
    const [first] = (await readDiscovery(adapter, ctx)).jobs;
    expect(first?.sourceUrl).toContain('/campus/detail?jobAdId=');
    if (!first) return;
    await expect(
      adapter.normalize({ discovered: first, detail: null }, ctx),
    ).resolves.toMatchObject({
      job: { recruitmentCategory: 'campus', employmentType: '全职' },
    });
  });
  it('keeps OPPO campus records when only one official body field is present', async () => {
    const body = await fixture('oppo/intern/page-1.json');
    const campusBody = structuredClone(body) as ReturnType<typeof oppoInternListSchema.parse>;
    const [first, second] = campusBody.data.records;
    if (!first || !second) throw new Error('缺少 OPPO 样本');
    campusBody.data.records = [
      { ...first, projectId: 30, recruitmentType: 'Graduate', positionRequire: '' },
      {
        ...second,
        projectId: 31,
        recruitmentType: 'doctor',
        positionDesc: '',
        positionRequire: '',
      },
    ];
    const adapter = createOppoCampusAdapter();
    const config = oppoInternConfigSchema.parse({ pageSize: 2 });
    const ctx = context(adapter.metadata.key, config, campusBody);
    const [valid, empty] = (await readDiscovery(adapter, ctx)).jobs;
    expect(valid?.skip).toBeUndefined();
    expect(empty?.skip).toMatchObject({
      reason: 'missing_official_body',
      recruitmentCategory: 'campus',
    });
    if (!valid) throw new Error('未发现有效的 OPPO 职位');
    await expect(
      adapter.normalize({ discovered: valid, detail: null }, ctx),
    ).resolves.toMatchObject({ job: { description: first.positionDesc } });
    await expect(collectDiscovery(adapter.discover(ctx))).resolves.toMatchObject({
      completion: { diagnostics: { absenceReliable: false } },
    });
  });

  it('uses record-level evidence for NetEase mixed recruitment categories', async () => {
    const body = await fixture('netease/mixed/page-1.json');
    const adapter = createNeteaseAdapter();
    const config = neteaseConfigSchema.parse({ pageSize: 2 });
    const ctx = context('netease.intern', config, body);
    const jobs = (await readDiscovery(adapter, ctx)).jobs;
    expect(jobs).toHaveLength(2);
    const normalized = await Promise.all(
      jobs.map((job) => adapter.normalize({ discovered: job, detail: null }, ctx)),
    );
    expect(normalized.map((item) => item.job.recruitmentCategory)).toEqual([
      'internship',
      'social',
    ]);
    expect(normalized[0]?.job.detailUrl).toContain('/job-detail.html?id=53708');
  });

  it.each([1, 3, 4])(
    'deduplicates Xiaomi internship pages with reported total %s',
    async (total) => {
      const first = (await fixture('xiaomi/intern/page-1.json')) as {
        data: { list: { jobPostId: string }[]; total: number };
      };
      first.data.total = total;
      const second = structuredClone(first);
      second.data.list = second.data.list.slice(0, 1);
      const config = xiaomiInternConfigSchema.parse({ pageSize: 2 });
      const pages = [first, second];
      const discovery = await collectDiscovery(
        createXiaomiInternAdapter().discover({
          ...context('xiaomi.intern', config, first),
          http: sampleClient(() => pages.shift()),
        }),
      );
      expect(discovery.ids).toEqual(first.data.list.map((job) => job.jobPostId));
      expect(discovery.completion).toMatchObject({
        coverage: 'complete',
        pages: 2,
        discoveredCount: 2,
        diagnostics: { reason: null, duplicateIds: 1, absenceReliable: false },
      });
    },
  );

  it.each([createXiaomiCampusAdapter, createXiaomiSocialAdapter])(
    'keeps valid Xiaomi jobs when the official list includes blanks and duplicates',
    async (createAdapter) => {
      const body = (await fixture('xiaomi/intern/page-1.json')) as {
        data: { list: Record<string, unknown>[]; total: number };
      };
      const [valid, other] = body.data.list;
      if (!valid || !other) throw new Error('Xiaomi fixture requires two jobs');
      body.data.list = [
        { ...valid, requirement: '  ' },
        { ...other, requirement: '' },
        valid,
        valid,
      ];
      body.data.total = 4;
      const adapter = createAdapter();
      const config = xiaomiInternConfigSchema.parse({ pageSize: 5 });
      const discovery = await collectDiscovery(
        adapter.discover(context(adapter.metadata.key, config, body)),
      );
      expect(discovery.ids).toEqual([valid.jobPostId]);
      expect(discovery.completion).toMatchObject({
        coverage: 'complete',
        diagnostics: { duplicateIds: 1, absenceReliable: false },
      });
    },
  );

  it('keeps a changing reference total as diagnostics', async () => {
    const first = (await fixture('xiaomi/intern/page-1.json')) as {
      data: { list: Record<string, unknown>[]; total: number };
    };
    first.data.total = 3;
    const nextJob = { ...first.data.list[0] };
    nextJob.jobId = '7559917443185264999';
    nextJob.jobPostId = '7559917443185379999';
    nextJob.url = 'https://xiaomi.jobs.f.mioffice.cn/topintern/position/7559917443185379999/detail';
    const second = structuredClone(first);
    second.data.list = [nextJob];
    second.data.total = 4;
    const config = xiaomiInternConfigSchema.parse({ pageSize: 2 });
    const pages = [first, second];
    const discoverContext = {
      ...context('xiaomi.intern', config, first),
      http: sampleClient(() => pages.shift()),
    };
    const discovery = await collectDiscovery(createXiaomiInternAdapter().discover(discoverContext));
    expect(discovery.completion).toMatchObject({
      coverage: 'complete',
      diagnostics: { reason: null, totalChanged: true, absenceReliable: false },
    });
  });
});
