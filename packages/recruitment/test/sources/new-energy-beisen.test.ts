import { describe, expect, it } from 'vitest';
import { manufacturingFixtures } from '../fixtures/smart-manufacturing.js';
import { createBeisenManufacturingAdapter } from '../../src/sources/shared/beisen/adapter.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { offlineSources, readDiscovery, sampleClient } from './offline-http.js';

const runtime = createFirstPartySourceComposition();
const { registry } = runtime;
const offline = offlineSources(runtime);
const context = offline.context('sunwoda.campus', () => ({ Code: 200, Count: 0, Data: [] }));

describe('新能源官网招聘协议', () => {
  it('北森直接按静态编号查询，未声明的门户不携带分类', async () => {
    const adapter = createBeisenManufacturingAdapter(
      { slug: 'sample', name: '样本' },
      'example.com',
      'campus',
      { direction: 'ClassificationOne' },
    );
    const bodies: unknown[] = [];
    const ctx = {
      ...context,
      config: {},
      categoryIds: ['7'],
      http: sampleClient((r) => {
        bodies.push(JSON.parse(r.body ?? '{}'));
        return { Code: 200, Data: [], Count: 0 };
      }),
    };
    for await (const event of adapter.discover(ctx)) expect(event.type).not.toBe('job');
    expect(bodies[0]).toMatchObject({ Category: ['2'], KeyWords: '' });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toHaveProperty('ClassificationOne', [7]);
    // 即使与已核实租户同名，未声明能力的入口也不能发起字典请求或附带筛选。
    const undeclared = createBeisenManufacturingAdapter(
      { slug: 'cosmx', name: '样本' },
      'example.com',
      'campus',
    );
    bodies.length = 0;
    for await (const event of undeclared.discover(ctx)) expect(event.type).not.toBe('job');
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toHaveProperty('ClassificationOne');
  });
  it('北森职位只含占位或显式空正文时保留发现和分类，另一栏的有效短句正常归一化', async () => {
    const adapter = registry.resolve('sunwoda.campus', {}).adapter;
    const first = {
      ...manufacturingFixtures.beisen,
      CategoryId: '2',
      Duty: '<p>/</p>',
      Require: '--',
    };
    const blank = { ...first, Id: 'ffffed12-2e20-40c5-960d-d94d553aa539', Duty: null, Require: '' };
    const meaningful = {
      ...first,
      Id: '479e6a25-a828-4829-9309-cec430fdbb3b',
      Require: '无经验要求',
    };
    const numbered = {
      ...first,
      Id: 'dd8bdb40-ef18-4452-8b96-88c556e32c20',
      Duty: '1、<br>2、',
      Require: '1',
    };
    const records = [first, blank, meaningful, numbered];
    const { jobs, complete } = await readDiscovery(
      adapter,
      offline.context('sunwoda.campus', () => ({
        Code: 200,
        Count: records.length,
        Data: records,
      })),
    );
    expect(jobs.map((job) => [job.externalJobId, job.skip?.reason])).toEqual([
      [first.Id, 'missing_official_body'],
      [blank.Id, 'missing_official_body'],
      [meaningful.Id, undefined],
      [numbered.Id, 'missing_official_body'],
    ]);
    expect(complete).toMatchObject({
      type: 'complete',
      coverage: 'complete',
      discoveredCount: 4,
    });
    const admitted = jobs.find((job) => job.externalJobId === meaningful.Id);
    if (!admitted) throw new Error('Missing admitted job');
    const normalized = await adapter.normalize({ discovered: admitted, detail: null }, context);
    expect(normalized.job.description).toContain('无经验要求');
    expect(normalized.missingOfficialBody).toBeUndefined();
  });
  it('万向在聘列表提供正文和稳定申请地址，社招专题独立保留地点和发布单位', async () => {
    for (const [key, group] of [
      ['wanxiang.social', true],
      ['wanxiang.social.project', false],
    ] as const) {
      const adapter = registry.resolve(key, {}).adapter;
      const detailUrl = group
        ? 'https://www.wanxiang.com.cn/index.php/join'
        : 'https://jobs.51job.com/all/123.html';
      const applyUrl = group ? 'https://www.wanxiang.com.cn/index.php/apply/123' : detailUrl;
      const raw = {
        id: '123',
        title: '合成职位',
        description: '合成职责',
        location: group ? '' : '杭州',
        education: '',
        department: group ? '' : '合成分公司',
        employment: '',
        detailUrl,
        applyUrl,
      };
      const { job } = await adapter.normalize(
        { discovered: { externalJobId: raw.id, sourceUrl: detailUrl, raw }, detail: null },
        context,
      );
      expect(job).toMatchObject({
        detailUrl,
        applyUrl,
        recruitmentCategory: group ? null : 'social',
        locations: group ? [] : ['杭州'],
        department: group ? null : '合成分公司',
      });
    }
  });
  it('校验前程无忧移动网申的项目与职位编号，误指其他项目的申请地址不能入库', async () => {
    const adapter = registry.resolve('qingtao.campus', {}).adapter;
    const raw = {
      JobID: 'ab16236d-6f06-4d69-8ce2-175fc01d7064',
      eHireJobID: '123',
      CjobName: '合成岗位',
      CJobInfo: '合成职责',
      JobAreaName: '成都',
      OrgName: '合成部门',
      DegreeName: '本科',
      Term: '全职',
      Url: '//xym.51job.com/personal/personal_applyjob.aspx?ctmid=9584734&jobid=123',
    };
    const normalize = (data: typeof raw): ReturnType<typeof adapter.normalize> =>
      adapter.normalize(
        {
          discovered: {
            externalJobId: data.eHireJobID,
            sourceUrl: adapter.metadata.canonicalEntryUrl,
            raw: data,
          },
          detail: null,
        },
        context,
      );
    expect((await normalize(raw)).job).toMatchObject({
      externalJobId: '123',
      recruitmentCategory: 'campus',
      locations: ['成都'],
    });
    expect(() => normalize({ ...raw, Url: raw.Url.replace('9584734', '999') })).toThrow(/identity/);
  });
  it('将北森空字段及哨兵日期归为空值，同时保留自定义博士分类的官方详情路由', async () => {
    const adapter = registry.resolve('sunwoda.campus', {}).adapter;
    const raw = {
      ...manufacturingFixtures.beisen,
      CategoryId: '1547436687',
      Kind: ' ',
      Degree: '',
      Org: '',
      ChangeDate: '0001-01-01T00:00:00',
    };
    const { job } = await adapter.normalize(
      {
        discovered: { externalJobId: raw.Id, sourceUrl: adapter.metadata.canonicalEntryUrl, raw },
        detail: null,
      },
      context,
    );
    expect(job).toMatchObject({
      publishedAt: null,
      employmentType: null,
      department: null,
      educationText: null,
      recruitmentCategory: 'campus',
      detailUrl: `https://sunwodacampus.zhiye.com/1547436687/detail?jobAdId=${raw.Id}`,
    });
    expect((await registry.resolve('sunwoda.intern', {}).adapter.healthCheck(context)).status).toBe(
      'healthy',
    );
  });
  it('独立保留厦钨实际职位投递链接及可展开正文的公司分栏', async () => {
    const adapter = registry.resolve('cxtc.campus', {}).adapter;
    const raw = {
      ctmid: '8893084',
      coid: '9882581',
      jobid: '12345',
      jobname: '合成研发岗位',
      jobinfo: '<p>合成研发职责</p>',
      poscode: '02',
      coname: '合成集团',
      divisionName: '合成部门',
      workareaname: '厦门',
      degreefrom: '本科',
      term: '全职',
    };
    const { job } = await adapter.normalize(
      {
        discovered: {
          externalJobId: raw.jobid,
          sourceUrl: adapter.metadata.canonicalEntryUrl,
          raw,
        },
        detail: null,
      },
      context,
    );
    expect(job).toMatchObject({
      description: '合成研发职责',
      department: '合成部门',
      detailUrl: 'https://campus.51job.com/cxtc2027/job.html?company=02',
      applyUrl: 'https://xyz.51job.com/external/apply.aspx?ctmid=8893084&jobid=12345',
    });
    // 属于同一项目和用人单位的未分栏职位仍然有正文和唯一投递链接。
    const unassigned = await adapter.normalize(
      {
        discovered: {
          externalJobId: raw.jobid,
          sourceUrl: adapter.metadata.canonicalEntryUrl,
          raw: { ...raw, poscode: '', divisionName: null },
        },
        detail: null,
      },
      context,
    );
    expect(unassigned.job.detailUrl).toBe(unassigned.job.applyUrl);
    expect(unassigned.job.department).toBeNull();
  });
});
