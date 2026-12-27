import type {
  DiscoverContext,
  SourceHttpRequest,
  SourcePageCollectionPage,
  SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { offlineSources, samplePage } from './offline-http.js';
import { describe, expect, it } from 'vitest';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { parseMokaJob } from '../../src/sources/shared/moka/protocol.js';
import { mokaSemiconductorFixture as moka } from '../fixtures/semiconductor.js';
import { manufacturingFixtures as f } from '../fixtures/smart-manufacturing.js';

const runtime = createFirstPartySourceComposition();
const { context, discover, normalized } = offlineSources(runtime);
/** 从真实注册表装配适配器；只替换匿名浏览器与 HTTP 端口，验证发现、详情和规范化。 */
function read(
  key: string,
  input: {
    browser?: (request: SourcePageCollectionRequest) => SourcePageCollectionPage['records'];
    http?: (request: SourceHttpRequest) => unknown;
    categoryIds?: string[];
  },
): ReturnType<typeof normalized> {
  return normalized(key, {
    ...context(key, (request) => {
      if (!input.http) throw new Error('意外 HTTP 请求');
      expect(request.sourceKey).toBe(key);
      return input.http(request);
    }),
    ...(input.categoryIds ? { categoryIds: input.categoryIds } : {}),

    ...(input.browser ? { page: samplePage(input.browser) } : {}),
  });
}

describe('汽车和工业装备官网契约（AME-002、AME-004）', () => {
  it.each([
    ['zeron.intern', 'campus', '202'],
    ['zeron.intern.social', 'social', '301'],
    ['zeron.campus', 'campus', '201'],
    ['zeron.social', 'social', '101'],

    ['insta360.intern', 'campus', '202'],
    ['insta360.intern.social', 'social', '301'],
    ['insta360.campus', 'campus', '201'],
    ['insta360.social', 'social', '101'],
  ] as const)('%s 无职类仍按两个门户的招聘性质分流', async (key, site, type) => {
    const host = key.startsWith('insta360.') ? 'arashivision' : 'zeron';
    const entry = `https://${host}.jobs.feishu.cn/${site}/position`;
    const jobs = await read(key, {
      browser(request) {
        expect(request.responseShape).toBe('ats-job-posts');
        expect(request.url).toBe(`${entry}/list`);
        const social = site === 'social';
        const parent = social ? { id: '1', name: '社招' } : { id: '2', name: '校招' };
        return [
          { id: social ? '301' : '202', name: '实习', parent },
          { id: social ? '101' : '201', name: '全职', parent },
        ].map((nature) => ({
          ...f.insta360,
          id: '880' + nature.id,
          detailUrl: `${entry}/880${nature.id}/detail`,
          recruit_type: nature,
        }));
      },
    });

    expect(jobs[0]).toMatchObject({
      externalJobId: '880' + type,
      recruitmentCategory: key.includes('.intern') ? 'internship' : site,
      locations: ['南京', '深圳'],
    });
    if (host === 'arashivision')
      expect(runtime.registry.resolve(key, {}).adapter.categoryId).toBeUndefined();
    expect(jobs.map((job) => job.detailUrl)).toEqual([`${entry}/880${type}/detail`]);
  });

  it.each([
    ['hirain.intern', 'campus', ['168293'], 'internship'],
    ['hirain.campus', 'campus', ['168294', '170270'], 'campus'],
    ['hirain.social', 'social', ['171979', '168299', '170245'], 'social'],
  ] as const)('%s 各分区共享限频，去重并保留独有职位的详情站点', async (key, site, ids, type) => {
    const entry = `https://app.mokahr.com/${site}-recruitment/jingweihengrun/`;
    let count = 0;
    const jobs = await read(key, {
      browser(request) {
        const index = count++;
        expect(request.rateLimitKey ?? request.sourceKey).toBe(key);
        expect(request.url).toBe(`${entry}${String(ids[index])}#/jobs`);
        const row = {
          ...moka,
          orgId: 'jingweihengrun',
          projectFolder: null,
          hireMode: site === 'social' ? 1 : 2,
          commitment: type === 'internship' ? '实习' : '全职',
        };
        const shared = parseMokaJob(row, key);
        const other = parseMokaJob(
          { ...row, id: f.id, commitment: type === 'internship' ? '兼职' : '实习' },
          key,
        );
        if (index === 0) return [shared, other];
        const id = f.id.slice(0, -1) + String(index + 1);
        return [shared, other, parseMokaJob({ ...row, id }, key)];
      },
    });
    expect(jobs.map((job) => job.recruitmentCategory)).toEqual(ids.map(() => type));
    expect(jobs.map((job) => job.detailUrl)).toEqual(
      ids.map(
        (id, index) =>
          `${entry}${id}#/job/${index ? f.id.slice(0, -1) + String(index + 1) : moka.id}`,
      ),
    );
  });

  it('节卡校招只查中文已发布岗位，同名同链接按官网编号区分', async () => {
    const jobs = await read('jaka.campus', {
      http(request) {
        expect(request.url).toBe('https://www.jaka.com/prod-api/api/recruit/position/list');
        expect(request.headers).toMatchObject({ languagesCode: 'zh' });
        expect(JSON.parse(request.body ?? '{}')).toEqual({ status: 2, recruitType: 1 });
        return {
          code: 200,
          data: [10, 11].map((id) => ({
            id,
            status: '2',
            languagesCode: 'zh',
            recruitType: 1,
            positionName: '合成硬件工程师',
            positionDesc: '<p>硬件调试</p>',
            deliverQualification: '<p>具备电路设计经验</p>',
            workAddress: '上海市闵行区',
          })),
        };
      },
    });
    expect(jobs.map((job) => job.externalJobId)).toEqual(['10', '11']);
    expect(jobs[0]).toMatchObject({
      detailUrl: 'https://www.jaka.com/zh/position/',
      locations: ['上海市闵行区'],
    });
    expect(jobs[0]?.description).toContain('具备电路设计经验');
  });

  it('节卡北森仅查社招，按本门户职类字典筛选研发', async () => {
    const jobs = await read('jaka.social', {
      categoryIds: ['5'],
      http(request) {
        const body: unknown = JSON.parse(request.body ?? '{}');
        expect(body).toMatchObject({
          Category: ['1'],
          PortalId: '5de1c896-5eed-4345-b6fa-4b9c32048aba',
        });
        expect(body).toMatchObject({ ClassificationOne: [5] });
        return { Code: 200, Count: 1, Data: [{ ...f.beisen, CategoryId: '1' }] };
      },
    });
    expect(jobs[0]?.detailUrl).toBe(`https://jaka.zhiye.com/social/detail?jobAdId=${f.id}`);
  });

  it('奥普特同站岗位读取职责与要求，排除占位外链和通用福利', async () => {
    const jobs = await read('opt.social', {
      http(request) {
        if (request.url === 'https://www.optmv.com/join/society.html')
          return `<div class="job-list">
            <a href="https://www.baidu.com/" class="job-item">运控销售经理 社会招聘</a>
            <a href="/content/details217_987.html" class="job-item">社会招聘 合成工程师</a>
          </div>`;
        expect(request.url).toBe('https://www.optmv.com/content/details217_987.html');
        return `<h1 class="job-title"><span>合成工程师</span><span>长招</span></h1>
          <div class="job-meta-row">工作地点：东莞/苏州
          学历要求：本科</div>
          <div class="job-section"><h3>岗位职责</h3><p>视觉研发</p></div>
          <div class="job-section"><h3>任职要求</h3><p>熟悉光学</p></div>
          <div class="job-section"><h3>我们提供</h3><p>福利</p></div>`;
      },
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      title: '合成工程师',
      externalJobId: '987',
      locations: ['东莞', '苏州'],
    });
    expect(jobs[0]?.description).toContain('熟悉光学');
    expect(jobs[0]?.description).not.toContain('福利');
  });

  it('奥普特未知外链不能当成有效空列表', async () => {
    await expect(
      read('opt.social', {
        http: () =>
          '<div class="job-list"><a class="job-item" href="https://example.org/">社会招聘</a></div>',
      }),
    ).rejects.toMatchObject({ category: 'parse_changed' });
  });

  it.each([
    ['opt.campus', 1, 'campus'],
    ['opt.social.dayee', 2, 'society'],
  ] as const)('%s 使用大易对应招聘类型并保留职类请求', async (key, type, postType) => {
    const jobs = await read(key, {
      categoryIds: ['0/1227/109903'],
      http(request) {
        const row = {
          postName: '合成工程师',
          postId: 'ab12',
          company: '广东奥普特科技股份有限公司',
          recruitType: type,
          postType: '0/1227/109903',
          workContent: '研发成像系统',
        };
        const envelope = { state: '200', type: 'success' };
        if (request.url.includes('/listPositionDetail/')) return { ...envelope, data: row };
        expect(Object.fromEntries(new URLSearchParams(request.body))).toMatchObject({
          recruitType: String(type),
          postTypeCode: '0/1227/109903',
        });
        const pageForm = { pageData: [row], currentPage: 1, pageSize: 12, dataCount: 1 };
        return { ...envelope, data: { pageForm } };
      },
    });
    expect(jobs[0]?.detailUrl).toBe(
      `https://opt.hotjob.cn/SU6a8562191ad6db7cf8087df0/pb/posDetail.html?postId=ab12&postType=${postType}`,
    );
  });
});

/** 只用合成的公开字段驱动已注册适配器，按实际访问地址选取分区。 */
function fixture(
  key: string,
  records: (url: string) => Record<string, unknown>[],
  incomplete?: string,
): DiscoverContext<unknown> {
  return {
    ...context(key),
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

/** 合并门户可能只完成部分分区，需要单独保留完成事件和来源链接。 */
async function partitions(
  key: string,
  ctx: DiscoverContext<unknown>,
): Promise<{
  complete: Awaited<ReturnType<typeof discover>>['complete'];
  jobs: (string | null)[][];
}> {
  const { adapter } = runtime.registry.resolve(key, {});
  const { complete, jobs } = await discover(key, ctx);
  const normalized = await Promise.all(
    jobs.map((discovered) => adapter.normalize({ discovered, detail: null }, ctx)),
  );
  return {
    complete,
    jobs: normalized.map(({ job }) => [job.externalJobId, job.recruitmentCategory, job.detailUrl]),
  };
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
      expect((await partitions(key, context)).jobs).toEqual([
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
    const result = await partitions(key, fixture(key, cards));
    expect(result.complete).toMatchObject({ discoveredCount: 3, pages: 2, coverage: 'complete' });
    expect(result.jobs).toEqual([
      ['1', 'internship', root + '/884400/position/1/detail'],
      ['2', 'internship', root + '/campus/position/2/detail'],
      ['3', 'internship', root + '/campus/position/3/detail'],
    ]);
    const graduate = 'desaysv.campus';
    expect((await partitions(graduate, fixture(graduate, cards))).jobs).toEqual([
      ['4', 'campus', root + '/campus/position/4/detail'],
    ]);
    const incomplete = await partitions(key, fixture(key, cards, '/campus/'));
    expect(incomplete.complete).toMatchObject({
      coverage: 'partial',
      diagnostics: { absenceReliable: false },
    });
    await expect(
      partitions(
        graduate,
        fixture(graduate, (url) => [row(url, '4', '未知人才项目')]),
      ),
    ).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });

  it('卓驭的算法类职类编码与实习招聘类别各自独立', async () => {
    const key = 'zyt.intern';

    const ctx = context(key, (input) => {
      const body: unknown = JSON.parse(input.body ?? '{}');
      expect(body).toMatchObject({
        PortalId: 'bc107655-81f9-4b13-b330-f0f13d5dcd5a',
        Category: ['3'],
      });
      expect(body).toMatchObject({ ClassificationOne: [5] });
      const data = [{ ...f.beisen, CategoryId: '3', ClassificationOne: '算法类' }];

      return { Code: 200, Count: 1, Data: data };
    });
    const result = await partitions(key, { ...ctx, categoryIds: ['5'] });
    expect(result.jobs).toEqual([
      [f.id, 'internship', 'https://we.zyt.com/intern/detail?jobAdId=' + f.id],
    ]);
  });

  it('文远知行只在用工字段缺失且有明确实习生标记时使用职称，不能污染其他租户', () => {
    const job = {
      orgId: 'jingchi',
      id: f.id,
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

      const ctx = context(key, (input) => {
        expect(input.url).toBe('https://bsthr.zhiye.com/api/Jobad/GetJobAdPageList');
        const body: unknown = JSON.parse(input.body ?? '{}');
        expect(body).toMatchObject({ PortalId: '', Category: [category] });
        expect(body).not.toHaveProperty('ClassificationOne');

        return { Code: 200, Count: 0, Data: [] };
      });
      const result = await partitions(key, ctx);
      expect(result.complete).toMatchObject({ coverage: 'complete', discoveredCount: 0 });
    }
  });

  it('速腾按明确用工性质优先分流，只有核实过的社招站使用标题补充分流', () => {
    const job = {
      orgId: 'robosense',
      id: f.id,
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
    const id = f.id;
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
    const result = await partitions(key, fixture(key, cards));
    expect(result.jobs).toEqual([
      [id, 'social', root + '77883#/job/' + id],
      [extra, 'social', root + '118867#/job/' + extra],
    ]);
    expect(result.complete).toMatchObject({
      coverage: 'complete',
      discoveredCount: 2,
      diagnostics: { absenceReliable: true },
    });
    const partial = await partitions(key, fixture(key, cards, '/118867'));
    expect(partial.complete).toMatchObject({
      coverage: 'partial',
      diagnostics: { absenceReliable: false },
    });
  });
});
