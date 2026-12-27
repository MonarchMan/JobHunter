import { describe, expect, it } from 'vitest';
import { normalizeJobTaxonomy } from '../../src/domain/job/taxonomy.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { parseSkyverseDetail } from '../../src/sources/companies/skyverse/runtime.js';
import { parseMokaJob } from '../../src/sources/shared/moka/protocol.js';
import { selectCategoryIds } from '../../src/sync/family-scope.js';
import { mokaSemiconductorFixture } from '../fixtures/semiconductor.js';
import { offlineSources } from './offline-http.js';

const runtime = createFirstPartySourceComposition();
const { context, discover, normalized } = offlineSources(runtime);

/** 模拟中科飞测带构建哈希的栏目，旁栏推荐与主列表故意使用不同的职位编号。 */
function skyversePage(page: number): string {
  const next =
    page === 1
      ? `class="pagination-item next-page-a" onclick="javascript:location.href='/req/campus-list/?page=2'"`
      : 'class="pagination-item next-page-b disabled-b"';
  return `<html><head><title>校园招聘 - 中科飞测</title></head><body>
    <div class="jobs-abc"><div><a href="/req/details/?settingId=4&amp;id=${String(page)}">校招</a></div></div>
    <span class="pagination-item active-abc">${String(page)}</span><span ${next}>下一页</span>
    <aside><a href="/req/details/?id=99">急招职位</a></aside></body></html>`;
}

/** 首屏只回显职位编号，页尾申请入口还区分招聘栏目。 */
function skyverseDetail(id: string, setting = '4'): string {
  return `<div class="job-details-v">
    <span class="button-x apply-btn-header-x" onclick="javascript:location.href='/req/apply/?id=${id}'">申请职位</span>
    <div class="top-info-x"><span>发布时间：2024-02-29</span></div>
    <div class="title-x">合成光学算法工程师</div>
    <span class="status-item-y">全职</span><span class="location-x">深圳</span>
    <div class="list-a"><div>职位描述</div><div><p>晶圆光学检测算法开发。</p></div></div>
    <div class="footer-a">
      <span class="button-x apply-btn-header-x" onclick="javascript:location.href='/req/apply/?settingId=${setting}&amp;id=${id}'">申请职位</span>
    </div>
  </div>`;
}

describe('半导体海内外招聘站', () => {
  it.each([
    ['EMC实习生', 'internship'],
    ['实习生（销售业务域）', 'internship'],
    ['实习生招聘专员', 'social'],
    ['车规数字设计工程师', 'social'],
  ])('兆易创新仅按明确实习职称分流全职项目 %s', (title, expected) => {
    const job = {
      ...mokaSemiconductorFixture,
      orgId: 'gigadevice',
      hireMode: 1,
      commitment: '全职',
      projectFolder: null,
      title,
      zhineng: { name: '其它' },
    };
    expect(parseMokaJob(job, 'gigadevice.intern')).toMatchObject({
      category: expected,
      categoryId: '0',
    });
    const { adapter } = runtime.registry.resolve('gigadevice.social', {});
    expect(selectCategoryIds(adapter, ['研发'])).toEqual(['0', '137429']);
  });

  it('乐鑫官网三个渠道保留完整项目组合，使用独立列表直接采集', () => {
    const rows = runtime.catalog.filter(({ company }) => company.slug === 'espressif');
    expect(rows).toHaveLength(3);
    const queries: Record<string, [string, string][]> = {};
    for (const { sources, channel } of rows) {
      expect(channel.enabledByDefault).toBe(true);
      expect(channel.links).toBeUndefined();
      const key = 'espressif.' + channel.type;
      expect(sources).toMatchObject([{ adapterKey: key, supportStatus: 'supported' }]);
      const { metadata } = runtime.registry.resolve(key, {}).adapter;
      expect(metadata.capabilities).toMatchObject({ detail: 'inline', transport: 'browser' });
      const url = new URL(metadata.canonicalEntryUrl);
      expect(url.origin + url.pathname).toBe(
        'https://www.espressif.com/zh-hans/join-us/job-search',
      );
      queries[channel.type] = [...url.searchParams];
    }
    expect(queries).toEqual({
      intern: [
        ['field_job_classification_tid[0]', '2569'],
        ['field_job_classification_tid[1]', '2571'],
        ['field_job_classification_tid[2]', '2567'],
      ],
      campus: [
        ['field_job_classification_tid[0]', '2575'],
        ['field_job_classification_tid[1]', '2577'],
        ['field_job_classification_tid[2]', '2573'],
      ],
      social: [['field_job_classification_tid[0]', '2579']],
    });
  });

  it('中科飞测按下一页继续短页，不采集推荐栏，并核对申请编号', async () => {
    const key = 'skyverse.campus';
    const ctx = context(key, (request) => {
      const url = new URL(request.url);
      expect(url.hostname).toBe('job.skyverse.cn');
      if (url.pathname === '/req/campus-list/')
        return skyversePage(Number(url.searchParams.get('page')));
      expect(url.searchParams.get('settingId')).toBe('4');
      return skyverseDetail(url.searchParams.get('id') ?? '');
    });
    const rows = await normalized(key, ctx);
    expect(rows.map((row) => row.externalJobId)).toEqual(['1', '2']);
    expect(rows[0]).toMatchObject({
      title: '合成光学算法工程师',
      recruitmentCategory: 'campus',
      publishedAt: Date.parse('2024-02-28T16:00:00Z'),
      applyUrl: 'https://job.skyverse.cn/req/apply/?id=1&settingId=4',
      description: '晶圆光学检测算法开发。',
      locations: ['深圳'],
    });
    const mismatch = context(key, (request) =>
      request.url.includes('/details/') ? skyverseDetail('99') : skyversePage(1),
    );
    await expect(normalized(key, mismatch)).rejects.toMatchObject({ category: 'parse_changed' });
  });

  it.each([
    ['校园招聘', '社会招聘'],
    ['settingId=4', 'settingId=3'],
    ['page=2', 'page=3'],
    ['jobs-abc', 'other-abc'],
  ])('中科飞测栏目、身份或分页漂移时拒绝确认覆盖 %s', async (from, to) => {
    const key = 'skyverse.campus';
    const ctx = context(key, () => skyversePage(1).replace(from, to));
    await expect(discover(key, ctx)).rejects.toMatchObject({ category: 'parse_changed' });
  });

  it('中科飞测正文容器明确为空可跳过，容器消失仍必须报告异常', () => {
    const empty = skyverseDetail('17').replace('<p>晶圆光学检测算法开发。</p>', '');
    expect(parseSkyverseDetail(empty, '17', 'campus')).toMatchObject({ missingOfficialBody: true });
    expect(() => parseSkyverseDetail(empty.replace('<div></div>', ''), '17', 'campus')).toThrow();
  });

  it('中科飞测拒绝错栏和错号投递链接，日期无效时不借用推荐区的日期', () => {
    const html = skyverseDetail('17', '5');
    expect(() => parseSkyverseDetail(html, '17', 'social')).toThrow();
    expect(() =>
      parseSkyverseDetail(html.replace('&amp;id=17', '&amp;id=27'), '17', 'intern'),
    ).toThrow();
    const invalid = html.replace('2024-02-29', '2025-02-29');
    const extra = '<div class="top-info-a"><span>发布时间：2025-02-28</span></div>';
    expect(parseSkyverseDetail(invalid + extra, '17', 'intern').publishedAtMs).toBeNull();
  });

  it('详情给出的独立投递地址也必须属于官网白名单', async () => {
    const key = 'skyverse.campus';
    const ctx = context(key, (request) =>
      skyversePage(Number(new URL(request.url).searchParams.get('page'))),
    );
    const { adapter } = runtime.registry.resolve(key, {});
    const [discovered] = (await discover(key, ctx)).jobs;
    if (!discovered) throw new Error('缺少测试职位');
    const detail = {
      ...parseSkyverseDetail(skyverseDetail('1'), '1', 'campus'),
      recruitmentCategory: 'campus',
      detailUrl: discovered.sourceUrl,
      applyUrl: 'https://outside.example.org/apply',
    };
    expect(() => adapter.normalize({ discovered, detail }, ctx)).toThrow('outside official hosts');
  });

  it('同一官方编号跨栏目公开发布时保留各自的招聘性质和详情地址', async () => {
    const rows = [];
    for (const channel of ['campus', 'social']) {
      const key = 'skyverse.' + channel;
      const ctx = context(key, (request) => {
        if (request.url.includes('/details/'))
          return skyverseDetail('121', channel === 'campus' ? '4' : '3');
        const html = skyversePage(2).replace('id=2"', 'id=121"').replace('>2</span>', '>1</span>');
        return channel === 'campus'
          ? html
          : html.replace('校园招聘', '社会招聘').replace('settingId=4', 'settingId=3');
      });
      rows.push(...(await normalized(key, ctx)));
    }
    expect(rows.map((row) => row.externalJobId)).toEqual(['121', '121']);
    expect(rows.map((row) => row.recruitmentCategory)).toEqual(['campus', 'social']);
    expect(rows.map((row) => new URL(row.detailUrl).searchParams.get('settingId'))).toEqual([
      '4',
      '3',
    ]);
    expect(rows.map((row) => row.applyUrl)).toEqual([
      'https://job.skyverse.cn/req/apply/?id=121&settingId=4',
      'https://job.skyverse.cn/req/apply/?id=121&settingId=3',
    ]);
  });

  it('英伟达仅保留经核实的公告、大学招聘和中国区职位入口', () => {
    const rows = runtime.catalog.filter(({ company }) => company.slug === 'nvidia');
    expect(rows).toHaveLength(3);
    for (const { channel, sources } of rows) {
      expect(sources).toHaveLength(0);
      expect(channel.enabledByDefault).toBe(false);
    }
    expect(rows[0]?.channel.links?.['spring-2027']?.url).toContain('ejob.dhu.edu.cn/');
    expect(rows[1]?.channel.links?.university?.url).toContain('/university-recruiting/');
    expect(rows[2]?.channel.links?.['china-careers']?.url).toContain('location=China');
  });

  it.each([
    ['ASIC Verification Engineer', '研发', '芯片验证'],
    ['GPU Compiler LLVM Backend Intern', '研发', 'AI编译器'],
    ['晶圆缺陷检测算法工程师', '研发', '半导体量测'],
    ['DFI-光学算法工程师-社招', '研发', '光学算法'],
    ['模拟版图设计工程师', '研发', '芯片版图设计'],
    ['车规模拟设计工程师', '研发', '模拟IC'],
    ['晶圆量测设备销售经理', '销售', null],
  ])('优先保留具体岗位职责 %s', (title, jobFamily, jobSubfamily) => {
    expect(normalizeJobTaxonomy(title)).toEqual({ jobFamily, jobSubfamily });
  });
});
