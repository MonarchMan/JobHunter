import { parseId } from '@jobhunter/common/domain';
import type {
  DiscoveryEvent,
  DiscoverContext,
  SourceHttpRequest,
  SourceHttpResponse,
} from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it } from 'vitest';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { smartAutoIndustryPackage } from '../../src/sources/catalog/industries/smart-auto.js';
import { parseMokaJob } from '../../src/sources/shared/moka/protocol.js';
import { manufacturingFixtures } from '../fixtures/smart-manufacturing.js';

const { catalog, registry } = createFirstPartySourceComposition([smartAutoIndustryPackage]);

/** 只用合成的公开字段驱动已注册适配器，按实际访问地址选取分区。 */
function fixture(
  key: string,
  records: (url: string) => Record<string, unknown>[],
  incomplete?: string,
): DiscoverContext<unknown> {
  const entry = catalog.find((row) => row.sources.some((source) => source.adapterKey === key));
  const source = entry?.sources.find((item) => item.adapterKey === key);
  if (!entry || !source) throw new Error('缺少智能汽车来源');
  return {
    sourceId: parseId(source.id, 'JobSource'),
    companyId: parseId(entry.company.id, 'Company'),
    config: registry.resolve(key, {}).config,
    cursor: null,
    requestId: 'smart-auto-fixture',
    timeoutMs: 1000,
    signal: new AbortController().signal,
    http: { request: () => Promise.reject(new Error('不应请求真实网络')) },
    page: {
      snapshot: () => Promise.reject(new Error('不应读取网页快照')),
      collect({ url, sourceKey, rateLimitKey }) {
        expect(rateLimitKey ?? sourceKey).toBe(key);
        const rows = records(url);
        return Promise.resolve({
          coverage: incomplete && url.includes(incomplete) ? 'partial' : 'complete',
          pages: [{ page: 1, url, records: rows, total: rows.length, capturedAt: 1 }],
        });
      },
    },
  };
}

/** 对每个发现的有效职位执行真实规范化，避免只检查列表而忽略互补分区正文。 */
async function read(
  key: string,
  context: DiscoverContext<unknown>,
): Promise<{
  jobs: (string | null)[][];
  complete: Extract<DiscoveryEvent, { type: 'complete' }> | undefined;
}> {
  const { adapter } = registry.resolve(key, {});
  const jobs = [];
  let complete: Extract<DiscoveryEvent, { type: 'complete' }> | undefined;
  for await (const event of adapter.discover(context)) {
    if (event.type === 'complete') complete = event;
    if (event.type === 'job') {
      const { job } = await adapter.normalize({ discovered: event.job, detail: null }, context);
      jobs.push([job.externalJobId, job.recruitmentCategory, job.detailUrl]);
    }
  }
  return { jobs, complete };
}

/** 同名职位只凭招聘性质或官方项目分流。 */
function row(url: string, id: string, project?: string): Record<string, unknown> {
  return {
    id,
    title: '算法工程师',
    description: '负责感知研究',
    city_list: [{ name: '深圳' }],
    detailUrl: url.replace(/list$/u, id + '/detail'),
    ...(project
      ? { job_subject: { name: { zh_cn: project } } }
      : { recruit_type: { id: '202', name: '实习', parent: { id: '2', name: '校招' } } }),
  };
}

describe('智能驾驶企业公开招聘（AME-001、AME-004）', () => {
  it('小马智行按职位性质拆分实习与应届同名职位，不限制国内地点', async () => {
    const url = 'https://ponyai.jobs.feishu.cn/ponycampus/position/list';
    for (const [key, id, category] of [
      ['ponyai.intern', '2001', 'internship'],
      ['ponyai.campus', '2002', 'campus'],
    ] as const) {
      const context = fixture(key, (entry) => {
        expect(entry).toBe(url);
        return [
          row(entry, '2001'),
          {
            ...row(entry, '2002'),
            recruit_type: { id: '201', name: '正式', parent: { id: '2', name: '校招' } },
          },
        ];
      });
      expect((await read(key, context)).jobs).toEqual([
        [id, category, url.replace('list', id + '/detail')],
      ]);
    }
  });

  it('德赛西威合并重叠门户，保留次入口独有项目及对应链接', async () => {
    const root = 'https://yesv-desaysv.jobs.feishu.cn';
    const cards = (url: string): Record<string, unknown>[] =>
      url.includes('/884400/')
        ? [row(url, '1'), { ...row(url, '2'), description: '' }]
        : [
            row(url, '1', '日常实习生招聘项目'),
            row(url, '2', '日常实习生招聘项目'),
            row(url, '3', '日常实习生招聘项目'),
            row(url, '4', '2027届算法人才专项招聘'),
          ];
    const key = 'desaysv.intern';
    const result = await read(key, fixture(key, cards));
    expect(result.complete).toMatchObject({ discoveredCount: 3, pages: 2, coverage: 'complete' });
    expect(result.jobs).toEqual([
      ['1', 'internship', root + '/884400/position/1/detail'],
      ['2', 'internship', root + '/campus/position/2/detail'],
      ['3', 'internship', root + '/campus/position/3/detail'],
    ]);
    const graduate = 'desaysv.campus';
    expect((await read(graduate, fixture(graduate, cards))).jobs).toEqual([
      ['4', 'campus', root + '/campus/position/4/detail'],
    ]);
    const incomplete = await read(key, fixture(key, cards, '/campus/'));
    expect(incomplete.complete).toMatchObject({
      coverage: 'partial',
      diagnostics: { absenceReliable: false },
    });
    await expect(
      read(
        graduate,
        fixture(graduate, (url) => [row(url, '4', '未知人才项目')]),
      ),
    ).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });

  it('卓驭的算法类职类编码与实习招聘类别各自独立', async () => {
    const key = 'zyt.intern';
    const context = fixture(key, () => []);
    const request = <T>(input: SourceHttpRequest): Promise<SourceHttpResponse<T>> => {
      const body: unknown = JSON.parse(input.body ?? '{}');
      expect(body).toMatchObject({
        PortalId: 'bc107655-81f9-4b13-b330-f0f13d5dcd5a',
        Category: ['3'],
      });
      const dictionary = input.url.endsWith('/GetJobAdSearchConditions');
      if (!dictionary) expect(body).toMatchObject({ ClassificationOne: [5] });
      const data = dictionary
        ? [{ Value: 'ClassificationOne', Name: '职位类型', Data: [{ Value: 5, Text: '算法类' }] }]
        : [{ ...manufacturingFixtures.beisen, CategoryId: '3', ClassificationOne: '算法类' }];
      return Promise.resolve({
        status: 200,
        url: input.url,
        headers: new Headers(),
        body: { Code: 200, Count: 1, Data: data } as T,
      });
    };
    const result = await read(key, { ...context, categoryIds: ['算法类'], http: { request } });
    expect(result.jobs).toEqual([
      [
        manufacturingFixtures.id,
        'internship',
        'https://we.zyt.com/intern/detail?jobAdId=' + manufacturingFixtures.id,
      ],
    ]);
  });

  it('文远知行只在用工字段缺失且有明确实习生标记时使用职称，不能污染其他租户', () => {
    const job = {
      orgId: 'jingchi',
      id: manufacturingFixtures.id,
      status: 'open',
      title: '算法实习生（可转正）',
      hireMode: 2,
    };
    expect(parseMokaJob(job, 'weride.intern').category).toBe('internship');
    expect(parseMokaJob({ ...job, hireMode: 1 }, 'weride.intern.social').category).toBe(
      'internship',
    );
    for (const title of ['实习生招聘专员', '校招工程师（有实习经验优先）', '实习生管理岗位'])
      expect(parseMokaJob({ ...job, title }, 'weride.campus').category).toBe('campus');
    expect(parseMokaJob({ ...job, commitment: '全职' }, 'weride.campus').category).toBe('campus');
    expect(
      parseMokaJob({ ...job, projectFolder: { name: '应届生招聘' } }, 'weride.campus').category,
    ).toBe('campus');
    expect(() => parseMokaJob({ ...job, orgId: 'weride' }, 'weride.campus')).toThrow(
      'Moka job company differs.',
    );
    expect(parseMokaJob({ ...job, orgId: 'amec' }, 'amec.campus').category).toBe('campus');
  });
});

describe('芯片和激光雷达企业公开招聘（AME-002、AME-004）', () => {
  it('黑芝麻按栏目请求，职类不完整时不能下推筛选，官网明确空列表正常完成', async () => {
    for (const [channel, category] of [
      ['intern', '3'],
      ['campus', '2'],
      ['social', '1'],
    ] as const) {
      const key = 'blacksesame.' + channel;
      const context = fixture(key, () => []);
      const request = <T>(input: SourceHttpRequest): Promise<SourceHttpResponse<T>> => {
        expect(input.url).toBe('https://bsthr.zhiye.com/api/Jobad/GetJobAdPageList');
        const body: unknown = JSON.parse(input.body ?? '{}');
        expect(body).toMatchObject({ PortalId: '', Category: [category] });
        expect(body).not.toHaveProperty('ClassificationOne');
        return Promise.resolve({
          status: 200,
          url: input.url,
          headers: new Headers(),
          body: { Code: 200, Count: 0, Data: [] } as T,
        });
      };
      const result = await read(key, { ...context, http: { request } });
      expect(result.complete).toMatchObject({ coverage: 'complete', discoveredCount: 0 });
    }
  });

  it('速腾按明确用工性质优先分流，只有核实过的社招站使用标题补充分流', () => {
    const job = {
      orgId: 'robosense',
      id: manufacturingFixtures.id,
      title: '测试工艺工程师（实习）',
      status: 'open',
      hireMode: 1,
    };
    expect(parseMokaJob(job, 'robosense.intern.social').category).toBe('internship');
    expect(parseMokaJob(job, 'robosense.intern').category).toBe('social');
    expect(parseMokaJob({ ...job, commitment: '全职' }, 'robosense.social').category).toBe(
      'social',
    );
    expect(parseMokaJob({ ...job, title: '实习生招聘专员' }, 'robosense.social').category).toBe(
      'social',
    );
    const talent = { ...job, title: 'AI方向', hireMode: 2, projectFolder: { name: '天才罗伯特' } };
    expect(
      parseMokaJob({ ...talent, commitment: '实习' }, 'robosense.intern.talent').category,
    ).toBe('internship');
    expect(
      parseMokaJob({ ...talent, commitment: '全职' }, 'robosense.campus.talent').category,
    ).toBe('campus');
  });

  it('速腾实习与社会站合并重复 ID，保留独有职位及真实详情入口', async () => {
    const id = manufacturingFixtures.id;
    const extra = '00000000-0000-4000-8000-000000000002';
    const paused = '00000000-0000-4000-8000-000000000003';
    const root = 'https://app.mokahr.com/social-recruitment/robosense/';
    const row = parseMokaJob(
      {
        orgId: 'robosense',
        id,
        title: '机器人系统工程师',
        status: 'open',
        hireMode: 1,
        commitment: '全职',
        jobDescription: '负责机器人系统开发',
      },
      'robosense.social',
    );
    const cards = (url: string): Record<string, unknown>[] =>
      url.includes('77883')
        ? [row, { ...row, id: paused, status: 'pause' }]
        : [row, { ...row, id: extra }];
    const key = 'robosense.social';
    const result = await read(key, fixture(key, cards));
    expect(result.jobs).toEqual([
      [id, 'social', root + '77883#/job/' + id],
      [extra, 'social', root + '118867#/job/' + extra],
    ]);
    expect(result.complete).toMatchObject({
      coverage: 'complete',
      discoveredCount: 2,
      diagnostics: { absenceReliable: true },
    });
    const partial = await read(key, fixture(key, cards, '/118867'));
    expect(partial.complete).toMatchObject({
      coverage: 'partial',
      diagnostics: { absenceReliable: false },
    });
  });
});
