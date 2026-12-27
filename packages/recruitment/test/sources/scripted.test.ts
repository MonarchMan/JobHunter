import type {
  SourcePageClient,
  SourcePageCollection,
  DiscoveryEvent,
} from '@jobhunter/recruitment/source-contracts';
import {
  checkSource,
  readEvents,
  readDiscovery,
  readSample,
  sampleClient,
  createContext,
} from './offline-http.js';
import { describe, expect, it, vi } from 'vitest';
import {
  createAlibabaAdapter,
  createByteDanceAdapter,
  createDewuAdapter,
  createDewuInternAdapter,
  createDewuSocialAdapter,
  createHuaweiAdapter,
  createHuaweiCampusAdapter,
  createInlineChannelViewAdapter,
  createAlibabaSocialAdapter,
  createXiaohongshuAdapter,
  createXiaohongshuSocialAdapter,
  scriptedConfigSchema,
  type ScriptedConfig,
} from '../../src/sources/index.js';

const config = scriptedConfigSchema.parse({});
const context = createContext('alibaba.intern', config);

/** 浏览器只返回指定样本，页面和请求参数保留给协议断言。 */
function browser(
  collection: SourcePageCollection,
  options: Partial<ScriptedConfig> = {},
): ReturnType<typeof context> & {
  page: { collect: ReturnType<typeof vi.fn<NonNullable<SourcePageClient['collect']>>> };
} {
  const collect = vi.fn<NonNullable<SourcePageClient['collect']>>().mockResolvedValue(collection);
  const page = { snapshot: () => Promise.reject(new Error('意外的快照请求')), collect };
  return { ...context(), config: scriptedConfigSchema.parse(options), page };
}

async function collectionFixture(
  company: string,
  name = 'collection.json',
): Promise<SourcePageCollection> {
  return (await readSample(company + '/' + name)) as SourcePageCollection;
}

describe('script-reference source adapters', () => {
  it.each([
    [
      'alibaba',
      createAlibabaAdapter,
      ['ali-fixture-1'],
      {
        title: '算法工程师-多模态大模型（T-Star Lab 日常实习）',
        locations: ['杭州市'],
        description: '参与算法项目。',
        recruitmentCategory: 'internship',
        employmentType: '实习',
        detailUrl: 'https://campus-talent.alibaba.com/campus/position/ali-fixture-1',
      },
    ],
    [
      'huawei',
      createHuaweiAdapter,
      ['hw-fixture-1'],
      {
        title: '软件开发实习生',
        locations: ['东莞', '深圳'],
        description: '参与软件研发。\n\n本科在读。',
        recruitmentCategory: 'internship',
        employmentType: '实习',
        detailUrl: 'https://career.huawei.com/cn/job-details?advertisementId=30859',
      },
    ],
    [
      'bytedance',
      createByteDanceAdapter,
      ['byte-fixture-1', 'byte-fixture-2'],
      {
        title: '算法实习生',
        recruitmentCategory: 'internship',
        detailUrl: 'https://jobs.bytedance.com/position/1001/detail',
      },
    ],
  ] as const)('%s 浏览器采集契约、正文和官网链接', async (company, create, ids, expected) => {
    const collection = await collectionFixture(company);
    const ctx = browser(collection);
    const { job, complete } = await checkSource(create, ctx, ids, collection);
    expect(job).toMatchObject(expected);
    expect(job.applyUrl).toBe(job.detailUrl);
    if (company === 'bytedance') {
      expect(ctx.page.collect.mock.calls[0]?.[0].pageSize).toBeUndefined();
      expect(complete).toMatchObject({ cursor: null, pages: 2, discoveredCount: 2 });
    }
  });

  it('阿里社招保留控股集团范围、配置容量和五分钟预算，使用当前官网详情链接', async () => {
    const collection = await collectionFixture('alibaba');

    const ctx = browser(collection, { pageSize: 100 });
    const { jobs } = await readDiscovery(createAlibabaSocialAdapter(), ctx);
    expect(jobs.map((job) => job.sourceUrl)).toEqual([
      'https://talent.alibaba.com/off-campus/position-detail?positionId=ali-fixture-1',
    ]);
    expect(ctx.page.collect).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://talent.alibaba.com/off-campus/position-list?circleCodes=60000',
        allowedHosts: ['talent.alibaba.com'],
        pageSize: 100,
        operationTimeoutMs: 300_000,
      }),
    );
  });

  it.each([
    [createHuaweiAdapter, 'internship', 'CAMPUS'],
    [createHuaweiCampusAdapter, 'campus', 'INTERN'],
  ] as const)('华为 %s 核对入口与职位性质', async (create, category, conflict) => {
    const adapter = create();
    const collection = await collectionFixture('huawei');
    const sample = collection.pages[0];
    if (!sample) throw new Error('Missing Huawei fixture.');
    const entry = adapter.metadata.canonicalEntryUrl;
    const raw = {
      ...sample.records[0],
      jobName: 'International 软件开发工程师',
      ...(category === 'campus' ? { scenarioName: '应届生' } : {}),
    };

    const ctx = browser(
      { ...collection, pages: [{ ...sample, url: entry, records: [raw] }] },
      { recruitmentType: category === 'internship' ? ['INTERN'] : [] },
    );
    const { collect } = ctx.page;
    const discover = (): Promise<DiscoveryEvent[]> => readEvents(adapter.discover(ctx));
    const events = await discover();
    const job = events.find((event) => event.type === 'job');
    if (!job) throw new Error('Missing Huawei job.');
    expect(job.category).toBe(category);
    await expect(
      adapter.normalize({ discovered: job.job, detail: null }, ctx),
    ).resolves.toMatchObject({ job: { recruitmentCategory: category } });

    collect.mockResolvedValueOnce({
      ...collection,
      pages: [{ ...sample, url: entry, records: [{ ...raw, recruitmentType: conflict }] }],
    });
    await expect(discover()).rejects.toThrow(/职位性质/);
    const scenarioName = category === 'campus' ? '实习生' : '应届生';
    collect.mockResolvedValueOnce({
      ...collection,
      pages: [{ ...sample, url: entry, records: [{ ...raw, scenarioName }] }],
    });
    if (category === 'campus') {
      const excluded = await discover();
      expect(excluded.at(-1)).toMatchObject({
        discoveredCount: 0,
        diagnostics: { absenceReliable: false },
      });
    } else {
      await expect(discover()).rejects.toThrow(/职位性质/);
    }
    const other = category === 'campus' ? createHuaweiAdapter() : createHuaweiCampusAdapter();
    collect.mockResolvedValueOnce({
      ...collection,
      pages: [{ ...sample, url: other.metadata.canonicalEntryUrl, records: [], total: 0 }],
    });
    await expect(discover()).rejects.toThrow(/入口筛选/);
  });

  it('华为按未筛选的校园总表核对分页，过滤实习与营地活动，拒绝未知及冲突场景', async () => {
    const adapter = createHuaweiCampusAdapter();
    const collection = await collectionFixture('huawei');
    const sample = collection.pages[0];
    if (!sample) throw new Error('Missing Huawei fixture.');
    const records = ['应届生', '实习生', '夏令营/冬令营'].map((scenarioName, index) => ({
      ...sample.records[0],
      id: String(index + 1),
      jobName: '软件开发工程师',
      scenarioCode: String(index),
      scenarioName,
    }));

    const ctx = browser(
      {
        ...collection,
        pages: [{ ...sample, url: adapter.metadata.canonicalEntryUrl, total: 3, records }],
      },
      { recruitmentType: [] },
    );
    const discover = (): Promise<DiscoveryEvent[]> => readEvents(adapter.discover(ctx));
    const events = await discover();
    expect(events.filter((event) => event.type === 'job')).toMatchObject([
      { category: 'campus', job: { externalJobId: '1' } },
    ]);
    expect(events.at(-1)).toMatchObject({ coverage: 'complete', discoveredCount: 1 });
    const row = records[0];
    if (!row) throw new Error('Missing Huawei scenario.');
    records.reverse();
    await expect(adapter.healthCheck(ctx)).resolves.toMatchObject({ status: 'healthy' });
    records.pop();
    await expect(adapter.healthCheck(ctx)).resolves.toMatchObject({ status: 'healthy' });
    records.push(row);
    row.scenarioCode = '1';
    await expect(discover()).rejects.toThrow(/场景/);
    row.scenarioCode = '3';
    row.scenarioName = '未知';
    await expect(discover()).rejects.toThrow(/场景/);
    Reflect.deleteProperty(row, 'scenarioCode');
    Reflect.deleteProperty(row, 'scenarioName');
    await expect(discover()).rejects.toThrow(/缺少职位场景/);
  });

  it.each([createByteDanceAdapter, createDewuAdapter])(
    '%s 缺少浏览器会话时报告访问受阻',
    async (factory) => {
      const adapter = factory();
      await expect(readDiscovery(adapter, context())).rejects.toMatchObject({
        category: 'access_blocked',
      });
      if (factory === createByteDanceAdapter)
        await expect(adapter.healthCheck(context())).resolves.toMatchObject({
          status: 'unhealthy',
          errorCategory: 'access_blocked',
        });
    },
  );

  it('字节跳动按一级类别查询并接受其下属二级职位', async () => {
    const adapter = createByteDanceAdapter();
    const collection = await collectionFixture('bytedance');
    const raw = collection.pages[0]?.records[0];
    const parent = { id: '100', name: '研发', depth: 1 };
    const child = { id: '101', name: '算法', depth: 2, parent };
    expect(adapter.categoryId?.({ ...raw, job_category: parent })).toBe('100');
    expect(adapter.categoryId?.({ ...raw, job_category: child })).toBe('100');
    expect(adapter.categoryId?.({ ...raw, job_category: { ...child, parent: null } })).toBeNull();

    const ctx = browser(collection);
    await readDiscovery(adapter, { ...ctx, categoryIds: ['100', '200'] });
    const request = ctx.page.collect.mock.calls[0]?.[0];
    if (!request) throw new Error('没有发起列表请求');
    const url = new URL(request.url);
    expect(url.searchParams.get('category')).toBe('100,200');
    expect(url.searchParams.get('limit')).toBe('100');
    expect(url.searchParams.has('location')).toBe(false);
  });

  it('does not classify a social job as internship from description text', async () => {
    const ctx = browser({
      coverage: 'complete',
      pages: [
        {
          page: 1,
          url: 'https://jobs.bytedance.com/experienced/position',
          total: 1,
          capturedAt: 1,
          records: [
            {
              id: 'byte-social-1',
              title: '交换机软件工程师',
              description: '负责实现网关并指导实习生。',
              employmentType: '社招 正式',
              detailUrl: 'https://jobs.bytedance.com/experienced/position/byte-social-1/detail',
            },
          ],
        },
      ],
    });
    const adapter = createByteDanceAdapter();
    const {
      jobs: [discovered],
    } = await readDiscovery(adapter, ctx);
    if (!discovered) throw new Error('没有发现社招职位');
    await expect(adapter.normalize({ discovered, detail: null }, ctx)).resolves.toMatchObject({
      job: { recruitmentCategory: 'social', employmentType: '社招 正式' },
    });
  });

  it('浏览器列表重复 ID 保持完整覆盖并禁用下架', async () => {
    const collection = await collectionFixture('dewu', 'duplicate-collection.json');

    const ctx = browser(collection, { pageSize: 20 });
    const { complete } = await checkSource(createDewuAdapter, ctx, ['2001'], collection);
    expect(ctx.page.collect.mock.calls[0]?.[0].pageSize).toBe(100);
    expect(complete).toMatchObject({
      type: 'complete',
      coverage: 'complete',
      diagnostics: { duplicateIds: 1, absenceReliable: false },
      discoveredCount: 1,
    });
  });

  it.each(['internship', 'social'] as const)(
    '得物 %s 跳过缺正文记录，保留同页有效职位',
    async (category) => {
      const fixture = await collectionFixture('dewu', 'duplicate-collection.json');
      const [first, second] = fixture.pages;
      const campus = first?.records[0];
      if (!first || !second || !campus) throw new Error('Expected two Dewu fixture pages.');
      const intern = {
        ...campus,
        id: '2002',
        detailUrl: 'https://poizon.jobs.feishu.cn/578078/position/2002/detail',
        recruit_type: { id: '202', name: '实习', parent: { id: '2', name: '校招' } },
        description: null,
        requirement: '参与系统开发。',
        city_list: [{ name: '上海' }],
      };

      const social = category === 'social';
      const records = social
        ? [
            { ...campus, description: '负责交易系统开发。', requirement: null },
            { ...campus, id: '2004', description: '', requirement: null },
          ]
        : [campus, { ...intern, id: '2003', requirement: null }];
      const pages = social
        ? [{ ...first, total: 2, records }]
        : [
            { ...first, total: 3, records },
            { ...second, total: 3, records: [intern] },
          ];
      const ctx = browser({ ...fixture, pages });
      const adapter = social ? createDewuSocialAdapter() : createDewuInternAdapter();
      const { jobs, complete } = await readDiscovery(adapter, ctx);
      expect(complete).toMatchObject({ coverage: 'complete', discoveredCount: 2 });
      expect(jobs.find((job) => job.skip)).toMatchObject({
        externalJobId: social ? '2004' : '2003',
        skip: { reason: 'missing_official_body', recruitmentCategory: category },
      });
      const discovered = jobs.find((job) => !job.skip);
      if (!discovered) throw new Error('缺少有效职位');
      const { job } = await adapter.normalize({ discovered, detail: null }, ctx);
      expect(job.recruitmentCategory).toBe(category);
      if (social) expect(job.description).toBe('负责交易系统开发。');
      else {
        expect(job).toMatchObject({
          externalJobId: '2002',
          description: '参与系统开发。',
          locations: ['上海'],
        });
        expect(complete.diagnostics).toMatchObject({ reason: null, absenceReliable: true });
        const campus = await readDiscovery(createDewuAdapter(), ctx);
        expect(campus.complete).toMatchObject({
          coverage: 'complete',
          discoveredCount: 1,
          diagnostics: { absenceReliable: true },
        });
      }
    },
  );

  it('渠道视图保留已知身份的异常行并继续发现同页正常记录', async () => {
    const ctx = browser({
      coverage: 'complete',
      pages: [
        {
          page: 1,
          url: 'https://campus-talent.alibaba.com/campus/position?batchId=100000560002',
          total: 2,
          capturedAt: 1,
          records: [
            { id: 'ali-invalid', positionName: '缺少岗位描述' },
            { id: 'ali-valid', positionName: '校招工程师', workContent: '研发' },
          ],
        },
      ],
    });
    const adapter = createInlineChannelViewAdapter({
      key: 'alibaba.campus',
      channel: 'campus',
      base: createAlibabaAdapter,
    });
    const { jobs } = await readDiscovery(adapter, ctx);
    expect(jobs.map((job) => job.externalJobId)).toEqual(['ali-invalid', 'ali-valid']);
    const [bad, good] = jobs;
    if (!bad || !good) throw new Error('Missing fixture rows.');
    await expect(adapter.normalize({ discovered: bad, detail: null }, ctx)).rejects.toMatchObject({
      category: 'parse_changed',
    });
    await expect(adapter.normalize({ discovered: good, detail: null }, ctx)).resolves.toMatchObject(
      { job: { title: '校招工程师' } },
    );
  });

  it('校招和社招仅接受明确成功的职位数组，错误响应和无关空数组不能用于下架', async () => {
    const data = { list: [], pageNum: 1, total: 0, totalPage: 0, pageSize: 10 };

    const request = (body: unknown): ReturnType<typeof context> =>
      context(sampleClient(() => body));
    for (const adapter of [createXiaohongshuAdapter(), createXiaohongshuSocialAdapter()]) {
      for (const body of [
        { success: false, data },
        { success: false, code: 500, data: { errors: [] } },
        { success: true, data: { errors: [] } },
        { data },
      ]) {
        await expect(
          adapter.discover(request(body))[Symbol.asyncIterator]().next(),
        ).rejects.toMatchObject({ category: 'parse_changed' });
      }

      const { complete } = await readDiscovery(adapter, request({ success: true, data }));
      expect(complete).toMatchObject({
        coverage: 'complete',
        discoveredCount: 0,
        diagnostics: { absenceReliable: true },
      });
    }
  });

  it.each([
    [4, 4, 2, false],
    [0, 0, 2, false],
    [3, 4, 2, false],
    [3, 3, 2, true],
    [3, 3, 1, true],
  ] as const)(
    '小红书首尾总数 %i/%i 页码 %i 重复 %s',
    async (total, secondTotal, secondPage, duplicate) => {
      const reason = secondPage === 1 ? 'pagination_page_mismatch' : null;
      const first = { positionId: 'first', positionName: '实习生', duty: '执行数据分析' };
      const second = { ...first, positionId: 'second' };
      const pages = [
        { total: total, pageNum: 1, list: [first, second] },
        {
          total: secondTotal,
          pageNum: secondPage,
          list: [duplicate ? first : { ...first, positionId: 'third' }],
        },
        { total: secondTotal, pageNum: 3, list: [] },
      ];

      const http = sampleClient(() => ({
        success: true,
        data: { ...pages.shift(), totalPage: 2, pageSize: 2 },
      }));
      const { jobs, complete } = await readDiscovery(createXiaohongshuAdapter(), {
        ...context(http),
        config: scriptedConfigSchema.parse({ pageSize: 2 }),
      });
      const discoveredCount = duplicate ? 2 : 3;
      expect(jobs).toHaveLength(discoveredCount);
      expect(complete).toMatchObject({
        type: 'complete',
        coverage: reason ? 'partial' : 'complete',
        discoveredCount,
        diagnostics: {
          reason: reason,
          absenceReliable: false,
          duplicateJobSamples: duplicate && !reason ? [{ id: 'first', pages: [1, 2] }] : [],
          pageCounts: reason
            ? [
                { page: 1, total: total, returned: 2, duplicateIds: 0 },
                { page: 1, total: secondTotal, returned: 1, duplicateIds: 0 },
              ]
            : [
                { page: 1, total: total, returned: 2, duplicateIds: 0 },
                {
                  page: 2,
                  total: secondTotal,
                  returned: 1,
                  duplicateIds: Number(duplicate),
                },
                { page: 3, total: secondTotal, returned: 0, duplicateIds: 0 },
              ],
        },
      });
    },
  );

  it('小红书匿名校招 JSON 的采集契约与官网链接', async () => {
    const fixture = (await readSample('xiaohongshu/page-1.json')) as { data: { list: unknown[] } };
    const empty = { ...fixture, data: { ...fixture.data, pageNum: 2, list: [] } };
    const http = sampleClient((request) =>
      request.body?.includes('"pageNum":1') ? fixture : empty,
    );
    const ctx = { ...context(http), config: scriptedConfigSchema.parse({ pageSize: 10 }) };
    const { job } = await checkSource(createXiaohongshuAdapter, ctx, ['red-fixture-1'], fixture);
    expect(job).toMatchObject({
      externalJobId: 'red-fixture-1',
      applyUrl: 'https://job.xiaohongshu.com/campus/position/red-fixture-1',
      title: '内容运营实习生',
      locations: ['上海'],
      recruitmentCategory: 'internship',
      detailUrl: 'https://job.xiaohongshu.com/campus/position/red-fixture-1',
    });
  });
});
