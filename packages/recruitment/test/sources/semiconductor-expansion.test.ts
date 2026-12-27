import { describe, expect, it } from 'vitest';
import { normalizeJobTaxonomy } from '../../src/domain/job/taxonomy.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { parseMokaJob } from '../../src/sources/shared/moka/protocol.js';
import { mokaSemiconductorFixture, ymtcFixture } from '../fixtures/semiconductor.js';
import { offlineSources } from './offline-http.js';

const runtime = createFirstPartySourceComposition();
const { context, normalized, discover } = offlineSources(runtime);

/** 概伦社招跨页重复同一职位，岗位内容允许更新，末页必须有停用导航。 */
function primariusPage(page: number): string {
  const next =
    page === 1
      ? '<a class="fal fa-angle-right" href="/training/list.html?cid=4&amp;page=2#list"></a>'
      : '<a class="disabled fal fa-angle-right" href="javascript:;"></a>';
  return `<div class="page_tit"><span>社会招聘</span></div>
    <ul class="job_list_ul"><li>
      <div class="title_con"><h3>研发工程师</h3><p><span>上海、北京</span></p></div>
      <div class="con"><h3>岗位描述</h3><p>研发工具${String(page)}</p></div>
    </li></ul><div class="pager"><a class="active">${String(page)}</a>${next}</div>`;
}

describe('半导体官网扩充', () => {
  it.each([
    ['mthreads.intern', '3', '芯片类', 'internship'],
    ['cxmt.campus', '2', '电路设计类', 'campus'],
    ['primarius.campus', '2', '研发', 'campus'],
  ] as const)('%s 按门户核对职类与渠道', async (key, id, name, type) => {
    const row = { ...ymtcFixture, CategoryId: id, ClassificationOne: name };
    const ctx = context(key, (request) => {
      const body: unknown = JSON.parse(request.body ?? '{}');
      expect(body).toMatchObject({ Category: [id], ClassificationOne: [5] });
      return { Code: 200, Count: 1, Data: [row] };
    });
    const jobs = await normalized(key, { ...ctx, categoryIds: ['5'] }, false);
    expect(jobs).toMatchObject([{ recruitmentCategory: type, externalJobId: row.Id }]);
    expect(runtime.registry.resolve(key, {}).adapter.categoryId?.(row)).toBe(name);
  });

  it.each([
    ['2024-07-22T15:12:33', '0001-01-01T00:00:00', 1721632353000],
    ['2026-11-01T15:12:33+05:00', '2026-12-01T01:02:03', Date.parse('2026-11-01T10:12:33Z')],
    ['0001-01-01T00:00:00', '2026-12-01T01:02:03', null],
    [undefined, '2026-12-01T01:02:03', null],
  ])('北森只读取发布时间，变更时间不参与回填 %s', async (PostDate, ChangeDate, expected) => {
    const key = 'mthreads.social';
    const row = { ...ymtcFixture, CategoryId: '1', PostDate, ChangeDate };
    const ctx = context(key, () => ({ Code: 200, Count: 1, Data: [row] }));
    expect(await normalized(key, ctx, false)).toMatchObject([{ publishedAt: expected }]);
  });

  it('长鑫普通社招和热招合并请求，详情仍使用各自的官网分区', async () => {
    const key = 'cxmt.social';
    const ctx = context(key, (request) => {
      const body: unknown = JSON.parse(request.body ?? '{}');
      expect(body).toMatchObject({ Category: ['1', '5'] });
      return { Code: 200, Count: 1, Data: [{ ...ymtcFixture, CategoryId: '5' }] };
    });
    expect(await normalized(key, ctx, false)).toMatchObject([
      { detailUrl: 'https://cxmt.zhiye.com/5/detail?jobAdId=' + ymtcFixture.Id },
    ]);
  });

  it('北方华创实习与校园大使分流，其他门户碰到未声明性质仍拒绝确认覆盖', async () => {
    const data = ['实习', '其他', '全职'].map((Kind, index) => ({
      ...ymtcFixture,
      Kind,
      Id: ymtcFixture.Id.slice(0, -1) + String(index),
    }));
    const reply = (): object => ({ Code: 200, Count: data.length, Data: data });
    const read = async (key: string): Promise<string[]> =>
      (await normalized(key, context(key, reply), false)).map((job) => job.externalJobId);
    expect(await read('naura.intern')).toEqual([data[0]?.Id]);
    expect(await read('naura.campus')).toEqual([data[1]?.Id, data[2]?.Id]);
    await expect(read('dreame.campus')).rejects.toMatchObject({ category: 'parse_changed' });
    data.push({ ...ymtcFixture, Kind: '未定' });
    await expect(read('naura.campus')).rejects.toMatchObject({ category: 'parse_changed' });
  });

  it('沐曦校招缺少性质和项目时只接受明确实习职称，正式性质优先', () => {
    const row = {
      ...mokaSemiconductorFixture,
      title: '研发实习生',
      orgId: 'metax-tech',
      commitment: null,
      projectFolder: null,
    };
    expect(parseMokaJob(row, 'metax.intern').category).toBe('internship');
    expect(parseMokaJob({ ...row, title: '实习生招聘专员' }, 'metax.campus').category).toBe(
      'campus',
    );
    expect(parseMokaJob({ ...row, commitment: '全职' }, 'metax.campus').category).toBe('campus');
  });

  it('概伦社招按明确下一页继续读取，同名同地点跨页使用相同身份并保留下架保护', async () => {
    const key = 'primarius.social';
    const ctx = context(key, (request) => {
      expect(request.headers?.['accept-language']).toContain('zh-CN');
      return primariusPage(Number(new URL(request.url).searchParams.get('page')));
    });
    const { jobs, complete } = await discover(key, ctx);
    expect(jobs).toHaveLength(1);
    expect(complete).toMatchObject({
      coverage: 'complete',
      pages: 2,
      diagnostics: { duplicateIds: 1, absenceReliable: false },
    });
  });

  it.each([
    ['社会招聘', '校园招聘'],
    ['page=2', 'page=3'],
    ['job_list_ul', 'empty'],
    ['<p>研发工具1</p>', ''],
  ])('概伦社招缺少有效 %s 不得当作空列表', async (before, after) => {
    const key = 'primarius.social';
    const ctx = context(key, () => primariusPage(1).replace(before, after));
    await expect(discover(key, ctx)).rejects.toMatchObject({ category: 'parse_changed' });
  });
});

describe('半导体岗位职责', () => {
  it.each([
    ['GPU 架构工程师', 'GPU架构设计'],
    ['GPU图形驱动开发工程师', 'GPU驱动开发'],
    ['GPU编译器研发工程师', 'AI编译器'],
    ['AI算子库性能优化工程师', '算子优化'],
    ['EDA软件开发工程师', 'EDA软件开发'],
    ['DRAM 电路设计工程师', '存储芯片设计'],
    ['数字后端设计工程师', '数字IC'],
    ['DRAM设计验证工程师', '芯片验证'],
  ])('%s 归入研发下的 %s', (title, jobSubfamily) => {
    expect(normalizeJobTaxonomy(title)).toEqual({ jobFamily: '研发', jobSubfamily });
  });

  it.each([
    ['GPU驱动开发测试工程师', '测试'],
    ['AI编译器产品经理', '产品'],
    ['EDA软件开发团队招聘专员', '职能'],
    ['存储芯片设计工具销售经理', '销售'],
  ])('%s 不因包含半导体产品名而误入研发', (title, family) => {
    expect(normalizeJobTaxonomy(title).jobFamily).toBe(family);
  });
});
