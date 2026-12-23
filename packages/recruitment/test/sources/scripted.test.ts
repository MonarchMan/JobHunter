import { assertExamples } from '../../../../scripts/test/examples.js';
import { readFile } from 'node:fs/promises';
import { parseId } from '@jobhunter/common/domain';
import type {
  DiscoverContext,
  DiscoveryEvent,
  SourceHttpClient,
  SourceHttpResponse,
  SourcePageCollection,
  SourcePageClient,
} from '@jobhunter/recruitment/source-contracts';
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

const companyId = parseId('018f0000-0000-7000-8000-000000000102', 'Company');
const sourceId = parseId('018f0000-0000-7000-8000-000000000202', 'JobSource');

/** 构造测试输入或执行断言的辅助逻辑。 */
async function collectionFixture(
  company: string,
  name = 'collection.json',
): Promise<SourcePageCollection> {
  return JSON.parse(
    await readFile(new URL(`./fixtures/${company}/${name}`, import.meta.url), 'utf8'),
  ) as SourcePageCollection;
}

/** 构造测试输入或执行断言的辅助逻辑。 */
function context(
  http: SourceHttpClient,
  config: ScriptedConfig,
  page?: SourcePageClient,
): DiscoverContext<ScriptedConfig> {
  return {
    sourceId,
    companyId,
    requestId: 'scripted-fixture',
    config,
    signal: new AbortController().signal,
    timeoutMs: 1_000,
    http,
    ...(page ? { page } : {}),
    cursor: null,
  };
}

describe('script-reference source adapters', () => {
  it('collects Alibaba campus records and normalizes provider fields', async () => {
    const collection = await collectionFixture('alibaba');
    const page: SourcePageClient = {
      snapshot: () => Promise.reject(new Error('snapshot is not used by browser transport')),
      collect: () => Promise.resolve(collection),
    };
    const http: SourceHttpClient = {
      request: () => Promise.reject(new Error('HTTP is not used by browser transport.')),
    };
    const config = scriptedConfigSchema.parse({});
    const adapter = createAlibabaAdapter();
    const events = [];
    for await (const event of adapter.discover(context(http, config, page))) events.push(event);
    expect(events).toContainEqual({ type: 'page', page: 1, discoveredCount: 1 });
    const job = events.find(
      (event): event is Extract<DiscoveryEvent, { type: 'job' }> => event.type === 'job',
    );
    if (!job) throw new Error('Fixture job was not discovered.');
    await expect(
      adapter.normalize({ discovered: job.job, detail: null }, { sourceId, companyId, config }),
    ).resolves.toMatchObject({
      job: {
        externalJobId: 'ali-fixture-1',
        title: '算法工程师-多模态大模型（T-Star Lab 日常实习）',
        locations: ['杭州市'],
        description: '参与算法项目。',
        recruitmentCategory: 'internship',
        employmentType: '实习',
        detailUrl: 'https://campus-talent.alibaba.com/campus/position/ali-fixture-1',
        applyUrl: 'https://campus-talent.alibaba.com/campus/position/ali-fixture-1',
      },
    });
  });

  it('阿里社招保留控股集团范围、配置容量和五分钟预算，使用当前官网详情链接', async () => {
    const collection = await collectionFixture('alibaba');
    const collect = vi.fn().mockResolvedValue(collection);
    const page: SourcePageClient = {
      snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
      collect,
    };
    const adapter = createAlibabaSocialAdapter();
    const ctx = context(
      { request: () => Promise.reject(new Error('Unexpected HTTP')) },
      adapter.configSchema.parse({ pageSize: 100 }),
      page,
    );
    const jobs = [];
    for await (const event of adapter.discover(ctx)) {
      if (event.type === 'job') jobs.push(event.job.sourceUrl);
    }
    expect(jobs).toEqual([
      'https://talent.alibaba.com/off-campus/position-detail?positionId=ali-fixture-1',
    ]);
    expect(collect).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://talent.alibaba.com/off-campus/position-list?circleCodes=60000',
        allowedHosts: ['talent.alibaba.com'],
        pageSize: 100,
        operationTimeoutMs: 300_000,
      }),
    );
  });

  it('collects Huawei campus records and normalizes internship fields', async () => {
    const collection = await collectionFixture('huawei');
    const page: SourcePageClient = {
      snapshot: () => Promise.reject(new Error('snapshot is not used by browser transport')),
      collect: () => Promise.resolve(collection),
    };
    const config = scriptedConfigSchema.parse({});
    const adapter = createHuaweiAdapter();
    const events = [];
    for await (const event of adapter.discover(
      context(
        { request: () => Promise.reject(new Error('HTTP is not used by browser transport.')) },
        config,
        page,
      ),
    )) {
      events.push(event);
    }
    const job = events.find(
      (event): event is Extract<DiscoveryEvent, { type: 'job' }> => event.type === 'job',
    );
    if (!job) throw new Error('Fixture job was not discovered.');
    await expect(
      adapter.normalize({ discovered: job.job, detail: null }, { sourceId, companyId, config }),
    ).resolves.toMatchObject({
      job: {
        externalJobId: 'hw-fixture-1',
        title: '软件开发实习生',
        locations: ['东莞', '深圳'],
        description: '参与软件研发。\n\n本科在读。',
        recruitmentCategory: 'internship',
        employmentType: '实习',
        detailUrl: 'https://career.huawei.com/cn/job-details?advertisementId=30859',
        applyUrl: 'https://career.huawei.com/cn/job-details?advertisementId=30859',
      },
    });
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
    const config = scriptedConfigSchema.parse({
      recruitmentType: category === 'internship' ? ['INTERN'] : [],
    });
    const collect = vi.fn<NonNullable<SourcePageClient['collect']>>().mockResolvedValue({
      ...collection,
      pages: [{ ...sample, url: entry, records: [raw] }],
    });
    const ctx = context({ request: () => Promise.reject(new Error('Unexpected HTTP')) }, config, {
      snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
      collect,
    });
    const discover = async (): Promise<DiscoveryEvent[]> => {
      const events: DiscoveryEvent[] = [];
      for await (const event of adapter.discover(ctx)) events.push(event);
      return events;
    };
    const events = await discover();
    const job = events.find((event) => event.type === 'job');
    if (!job) throw new Error('Missing Huawei job.');
    expect(job.category).toBe(category);
    await expect(
      adapter.normalize({ discovered: job.job, detail: null }, { sourceId, companyId, config }),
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
    const ctx = context(
      { request: () => Promise.reject(new Error('Unexpected HTTP')) },
      scriptedConfigSchema.parse({ recruitmentType: [] }),
      {
        snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
        collect: () =>
          Promise.resolve({
            ...collection,
            pages: [{ ...sample, url: adapter.metadata.canonicalEntryUrl, total: 3, records }],
          }),
      },
    );
    const records = ['应届生', '实习生', '夏令营/冬令营'].map((scenarioName, index) => ({
      ...sample.records[0],
      id: String(index + 1),
      jobName: '软件开发工程师',
      scenarioCode: String(index),
      scenarioName,
    }));
    const discover = async (): Promise<DiscoveryEvent[]> => {
      const events: DiscoveryEvent[] = [];
      for await (const event of adapter.discover(ctx)) events.push(event);
      return events;
    };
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

  it('reports missing provider-issued signatures as access blocked', async () => {
    const adapter = createByteDanceAdapter();
    const config = scriptedConfigSchema.parse({});
    const http: SourceHttpClient = { request: () => Promise.reject(new Error('must not request')) };
    await expect(
      adapter.discover(context(http, config))[Symbol.asyncIterator]().next(),
    ).rejects.toMatchObject({ category: 'access_blocked' });
    await expect(adapter.healthCheck(context(http, config))).resolves.toMatchObject({
      status: 'unhealthy',
      errorCategory: 'access_blocked',
    });
  });

  it('字节跳动按一级类别查询并接受其下属二级职位', async () => {
    const adapter = createByteDanceAdapter();
    const collection = await collectionFixture('bytedance');
    const raw = collection.pages[0]?.records[0];
    const parent = { id: '100', name: '研发', depth: 1 };
    const child = { id: '101', name: '算法', depth: 2, parent };
    expect(adapter.categoryId?.({ ...raw, job_category: parent })).toBe('100');
    expect(adapter.categoryId?.({ ...raw, job_category: child })).toBe('100');
    expect(adapter.categoryId?.({ ...raw, job_category: { ...child, parent: null } })).toBeNull();
    const ctx = context(
      { request: () => Promise.reject(Error('Unexpected HTTP')) },
      scriptedConfigSchema.parse({}),
      {
        snapshot: () => Promise.reject(Error('Unexpected snapshot')),
        collect(request) {
          const url = new URL(request.url);
          expect(url.searchParams.get('category')).toBe('100,200');
          expect(url.searchParams.get('limit')).toBe('100');
          expect(url.searchParams.has('location')).toBe(false);
          return Promise.resolve(collection);
        },
      },
    );
    for await (const event of adapter.discover({ ...ctx, categoryIds: ['100', '200'] }))
      expect(event.type).toBeDefined();
  });

  it('collects browser-rendered ByteDance pages and normalizes official detail URLs', async () => {
    const collection = await collectionFixture('bytedance');
    const page: SourcePageClient = {
      snapshot: () => Promise.reject(new Error('snapshot is not used by browser transport')),
      collect: (request) => {
        expect(request.pageSize).toBeUndefined();
        return Promise.resolve(collection);
      },
    };
    const adapter = createByteDanceAdapter();
    const config = scriptedConfigSchema.parse({});
    const events = [];
    for await (const event of adapter.discover(
      context(
        { request: () => Promise.reject(new Error('HTTP is not used by browser transport.')) },
        config,
        page,
      ),
    )) {
      events.push(event);
    }
    expect(events.at(-1)).toMatchObject({
      type: 'complete',
      coverage: 'complete',
      cursor: null,
      pages: 2,
      discoveredCount: 2,
    });
    const job = events.find(
      (event): event is Extract<DiscoveryEvent, { type: 'job' }> => event.type === 'job',
    );
    if (!job) throw new Error('Fixture job was not discovered.');
    await expect(
      adapter.normalize({ discovered: job.job, detail: null }, { sourceId, companyId, config }),
    ).resolves.toMatchObject({
      job: {
        externalJobId: 'byte-fixture-1',
        title: '算法实习生',
        recruitmentCategory: 'internship',
        detailUrl: 'https://jobs.bytedance.com/position/1001/detail',
        applyUrl: 'https://jobs.bytedance.com/position/1001/detail',
      },
    });
  });

  it('does not classify a social job as internship from description text', async () => {
    const collection: SourcePageCollection = {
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
    };
    const page: SourcePageClient = {
      snapshot: () => Promise.reject(new Error('snapshot is not used by browser transport')),
      collect: () => Promise.resolve(collection),
    };
    const config = scriptedConfigSchema.parse({});
    const adapter = createByteDanceAdapter();
    const events = [];
    for await (const event of adapter.discover(
      context(
        { request: () => Promise.reject(new Error('HTTP is not used by browser transport.')) },
        config,
        page,
      ),
    )) {
      events.push(event);
    }
    const discovered = events.find(
      (event): event is Extract<DiscoveryEvent, { type: 'job' }> => event.type === 'job',
    );
    if (!discovered) throw new Error('Fixture job was not discovered.');
    await expect(
      adapter.normalize(
        { discovered: discovered.job, detail: null },
        { sourceId, companyId, config },
      ),
    ).resolves.toMatchObject({
      job: { recruitmentCategory: 'social', employmentType: '社招 正式' },
    });
  });

  it('浏览器列表重复 ID 保持完整覆盖并禁用下架', async () => {
    const collection = await collectionFixture('dewu', 'duplicate-collection.json');
    const page: SourcePageClient = {
      snapshot: () => Promise.reject(new Error('snapshot is not used by browser transport')),
      collect: (request) => {
        expect(request.pageSize).toBe(100);
        return Promise.resolve(collection);
      },
    };
    const adapter = createDewuAdapter();
    const events = [];
    for await (const event of adapter.discover(
      context(
        { request: () => Promise.reject(new Error('HTTP is not used by browser transport.')) },
        scriptedConfigSchema.parse({ pageSize: 20 }),
        page,
      ),
    )) {
      events.push(event);
    }
    expect(events.at(-1)).toMatchObject({
      type: 'complete',
      coverage: 'complete',
      diagnostics: { duplicateIds: 1, absenceReliable: false },
      discoveredCount: 1,
    });
  });

  it('keeps valid Dewu interns and their official cities when another intern has no body', async () => {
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
    const data: typeof fixture = {
      ...fixture,
      pages: [
        { ...first, total: 3, records: [campus, { ...intern, id: '2003', requirement: null }] },
        { ...second, total: 3, records: [intern] },
      ],
    };
    const config = scriptedConfigSchema.parse({});
    const request = context(
      { request: () => Promise.reject(new Error('Unexpected HTTP')) },
      config,
      {
        snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
        collect: () => Promise.resolve(data),
      },
    );
    const adapter = createDewuInternAdapter();
    const events = [];
    for await (const event of adapter.discover(request)) events.push(event);
    const discovered = events.find((event) => event.type === 'job' && !event.job.skip);
    if (discovered?.type !== 'job')
      throw new Error('Expected the valid intern after the empty record.');
    expect(discovered.job.externalJobId).toBe('2002');
    await expect(
      adapter.normalize(
        { discovered: discovered.job, detail: null },
        { sourceId, companyId, config },
      ),
    ).resolves.toMatchObject({
      job: {
        recruitmentCategory: 'internship',
        description: '参与系统开发。',
        locations: ['上海'],
      },
    });
    expect(events.at(-1)).toMatchObject({
      coverage: 'complete',
      discoveredCount: 2,
      diagnostics: { reason: null, absenceReliable: true },
    });
    expect(
      events.find((event) => event.type === 'job' && event.job.externalJobId === '2003'),
    ).toMatchObject({
      job: { skip: { reason: 'missing_official_body', recruitmentCategory: 'internship' } },
    });
    const campusEvents = [];
    for await (const event of createDewuAdapter().discover(request)) campusEvents.push(event);
    expect(campusEvents.at(-1)).toMatchObject({
      coverage: 'complete',
      discoveredCount: 1,
      diagnostics: { absenceReliable: true },
    });
  });

  it('skips Dewu social records without official body', async () => {
    const fixture = await collectionFixture('dewu', 'duplicate-collection.json');
    const first = fixture.pages[0];
    const valid = first?.records[0];
    if (!first || !valid) throw new Error('Expected a Dewu fixture page.');
    const data: SourcePageCollection = {
      coverage: 'complete',
      pages: [
        {
          ...first,
          total: 2,
          records: [
            { ...valid, description: '负责交易系统开发。', requirement: null },
            { ...valid, id: '2004', description: '', requirement: null },
          ],
        },
      ],
    };
    const config = scriptedConfigSchema.parse({});
    const page: SourcePageClient = {
      snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
      collect: () => Promise.resolve(data),
    };
    const adapter = createDewuSocialAdapter();
    const events = [];
    for await (const event of adapter.discover(
      context({ request: () => Promise.reject(new Error('Unexpected HTTP')) }, config, page),
    ))
      events.push(event);
    expect(
      events.find((event) => event.type === 'job' && event.job.externalJobId === '2004'),
    ).toMatchObject({
      job: { skip: { reason: 'missing_official_body', recruitmentCategory: 'social' } },
    });
    const discovered = events.find((event) => event.type === 'job' && !event.job.skip);
    if (discovered?.type !== 'job') throw new Error('Expected the valid social record.');
    await expect(
      adapter.normalize(
        { discovered: discovered.job, detail: null },
        { sourceId, companyId, config },
      ),
    ).resolves.toMatchObject({
      job: { recruitmentCategory: 'social', description: '负责交易系统开发。' },
    });
    expect(events.at(-1)).toMatchObject({ coverage: 'complete', discoveredCount: 2 });
  });

  it('requires a browser collection session for browser transport', async () => {
    const adapter = createDewuAdapter();
    const config = scriptedConfigSchema.parse({});
    const discovery = adapter.discover(
      context(
        { request: () => Promise.reject(new Error('HTTP is not used by browser transport.')) },
        config,
      ),
    );
    const iterator = discovery[Symbol.asyncIterator]();
    await expect(iterator.next()).rejects.toMatchObject({ category: 'access_blocked' });
  });

  it('渠道视图保留已知身份的异常行并继续发现同页正常记录', async () => {
    const page: SourcePageClient = {
      snapshot: () => Promise.reject(new Error('snapshot is not used by browser transport')),
      collect: () =>
        Promise.resolve({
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
        }),
    };
    const adapter = createInlineChannelViewAdapter({
      key: 'alibaba.campus',
      channel: 'campus',
      base: createAlibabaAdapter,
    });
    const ctx = context(
      { request: () => Promise.reject(new Error('Unexpected HTTP')) },
      scriptedConfigSchema.parse({}),
      page,
    );
    const jobs = [];
    for await (const event of adapter.discover(ctx)) if (event.type === 'job') jobs.push(event.job);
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
    const request = (body: unknown): DiscoverContext<ScriptedConfig> =>
      context(
        {
          request: <T>(): Promise<SourceHttpResponse<T>> =>
            Promise.resolve({
              status: 200,
              headers: new Headers(),
              body: body as T,
              url: 'https://job.xiaohongshu.com',
            }),
        },
        scriptedConfigSchema.parse({}),
      );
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
      const events = [];
      for await (const event of adapter.discover(request({ success: true, data })))
        events.push(event);
      expect(events.at(-1)).toMatchObject({
        coverage: 'complete',
        discoveredCount: 0,
        diagnostics: { absenceReliable: true },
      });
    }
  });

  assertExamples([
    {
      total: 4,
      secondTotal: 4,
      secondPage: 2,
      duplicate: false,
      reason: null,
      coverage: 'complete',
    },
    {
      total: 0,
      secondTotal: 0,
      secondPage: 2,
      duplicate: false,
      reason: null,
      coverage: 'complete',
    },
    {
      total: 3,
      secondTotal: 4,
      secondPage: 2,
      duplicate: false,
      reason: null,
      coverage: 'complete',
    },
    {
      total: 3,
      secondTotal: 3,
      secondPage: 2,
      duplicate: true,
      reason: null,
      coverage: 'complete',
    },
    {
      total: 3,
      secondTotal: 3,
      secondPage: 1,
      duplicate: true,
      reason: 'pagination_page_mismatch',
      coverage: 'partial',
    },
  ])('validates Xiaohongshu pages independently of reported total (%j)', async (testCase) => {
    const first = { positionId: 'first', positionName: '实习生', duty: '执行数据分析' };
    const second = { ...first, positionId: 'second' };
    const pages = [
      { total: testCase.total, pageNum: 1, list: [first, second] },
      {
        total: testCase.secondTotal,
        pageNum: testCase.secondPage,
        list: [testCase.duplicate ? first : { ...first, positionId: 'third' }],
      },
      { total: testCase.secondTotal, pageNum: 3, list: [] },
    ];
    const http: SourceHttpClient = {
      request: <TBody>(
        request: Parameters<SourceHttpClient['request']>[0],
      ): Promise<SourceHttpResponse<TBody>> =>
        Promise.resolve({
          status: 200,
          url: request.url,
          headers: new Headers(),
          body: { success: true, data: { ...pages.shift(), totalPage: 2, pageSize: 2 } } as TBody,
        }),
    };
    const adapter = createXiaohongshuAdapter();
    const events = [];
    for await (const event of adapter.discover(
      context(http, scriptedConfigSchema.parse({ pageSize: 2 })),
    )) {
      events.push(event);
    }
    const discoveredCount = testCase.duplicate ? 2 : 3;
    expect(events.filter((event) => event.type === 'job')).toHaveLength(discoveredCount);
    expect(events.at(-1)).toMatchObject({
      type: 'complete',
      coverage: testCase.coverage,
      discoveredCount,
      diagnostics: {
        reason: testCase.reason,
        absenceReliable: false,
        duplicateJobSamples:
          testCase.duplicate && !testCase.reason ? [{ id: 'first', pages: [1, 2] }] : [],
        pageCounts: testCase.reason
          ? [
              { page: 1, total: testCase.total, returned: 2, duplicateIds: 0 },
              { page: 1, total: testCase.secondTotal, returned: 1, duplicateIds: 0 },
            ]
          : [
              { page: 1, total: testCase.total, returned: 2, duplicateIds: 0 },
              {
                page: 2,
                total: testCase.secondTotal,
                returned: 1,
                duplicateIds: Number(testCase.duplicate),
              },
              { page: 3, total: testCase.secondTotal, returned: 0, duplicateIds: 0 },
            ],
      },
    });
  });

  it('normalizes the anonymous Xiaohongshu campus response shape', async () => {
    const fixture = JSON.parse(
      await readFile(new URL('./fixtures/xiaohongshu/page-1.json', import.meta.url), 'utf8'),
    ) as { success: boolean; data: { pageNum: number; list: unknown[] } };
    const pages = [fixture, { ...fixture, data: { ...fixture.data, pageNum: 2, list: [] } }];
    const http: SourceHttpClient = {
      request: <TBody>(
        request: Parameters<SourceHttpClient['request']>[0],
      ): Promise<SourceHttpResponse<TBody>> =>
        Promise.resolve({
          status: 200,
          url: request.url,
          headers: new Headers({ 'content-type': 'application/json' }),
          body: pages.shift() as TBody,
        }),
    };
    const config = scriptedConfigSchema.parse({ pageSize: 10 });
    const adapter = createXiaohongshuAdapter();
    const events = [];
    for await (const event of adapter.discover(context(http, config))) events.push(event);
    const job = events.find(
      (event): event is Extract<DiscoveryEvent, { type: 'job' }> => event.type === 'job',
    );
    if (!job) throw new Error('Fixture job was not discovered.');
    await expect(
      adapter.normalize({ discovered: job.job, detail: null }, { sourceId, companyId, config }),
    ).resolves.toMatchObject({
      job: {
        externalJobId: 'red-fixture-1',
        title: '内容运营实习生',
        locations: ['上海'],
        recruitmentCategory: 'internship',
        detailUrl: 'https://job.xiaohongshu.com/campus/position/red-fixture-1',
        applyUrl: 'https://job.xiaohongshu.com/campus/position/red-fixture-1',
      },
    });
  });
});
