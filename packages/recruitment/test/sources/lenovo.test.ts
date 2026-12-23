import { parseId } from '@jobhunter/common/domain';
import {
  AdapterRegistry,
  type DiscoverContext,
  type DiscoveryEvent,
  type SourceHttpRequest,
  type SourceHttpResponse,
} from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it } from 'vitest';
import { companySourceRuntime } from '../../src/sources/companies/lenovo/runtime.js';
import { readSocialDetail, readSocialPage } from '../../src/sources/companies/lenovo/social.js';

const registry = new AdapterRegistry();
for (const register of Object.values(companySourceRuntime.adapters)) register(registry);

/** 官网公开字典与路由的独立预期，不从实现反推招聘性质。 */
const projects = [
  ['lenovo.intern', 2, 'internship'],
  ['lenovo.campus', 1, 'campus'],
  ['lenovo.campus.leaders', 3, 'campus'],
] as const;
const socialUrl =
  'https://jobs.lenovo.com/zh_CN/careers/SearchJobs/?13036=%5B12016619%5D&13036_format=6621&7715=%5B327883%5D&7715_format=3083&listFilterMode=1&jobRecordsPerPage=10';
const detailBase = 'https://jobs.lenovo.com/zh_CN/careers/JobDetail/';

/** 用合成样本经过实际注册入口，逐请求检查分区和域名。 */
function fixture(key: string, respond: (url: URL) => unknown): DiscoverContext<unknown> {
  const source = companySourceRuntime.member.catalog
    .flatMap((entry) => entry.sources)
    .find((entry) => entry.adapterKey === key);
  if (!source) throw new Error('缺少联想招聘分区');
  return {
    companyId: parseId('018f0000-0000-7000-8000-000000000802', 'Company'),
    sourceId: parseId(source.id, 'JobSource'),
    config: registry.resolve(key, {}).config,
    requestId: 'lenovo-fixture',
    signal: new AbortController().signal,
    timeoutMs: 1000,
    cursor: null,
    http: {
      request: <T>(request: SourceHttpRequest): Promise<SourceHttpResponse<T>> => {
        expect(request.sourceKey).toBe(key);
        const url = new URL(request.url);
        expect(url.hostname).toBe(
          key === 'lenovo.social' ? 'jobs.lenovo.com' : 'talent.lenovo.com.cn',
        );
        return Promise.resolve({
          status: 200,
          url: request.url,
          headers: new Headers(),
          body: respond(url) as T,
        });
      },
    },
  };
}

/** 收集分页终态，错误响应不能伪装为零岗位。 */
async function discover(key: string, context: DiscoverContext<unknown>): Promise<DiscoveryEvent[]> {
  const events = [];
  for await (const event of registry.resolve(key, {}).adapter.discover(context)) events.push(event);
  return events;
}

describe('联想校园门户（CEH-002）', () => {
  it.each(projects)('%s 在非招聘季仍需独立确认官网项目存在', async (key, type) => {
    const { metadata } = registry.resolve(key, {});
    expect(metadata.canonicalEntryUrl).toBe(
      'https://talent.lenovo.com.cn/position?projectType=' + String(type),
    );
    const statuses = [{ projectType: type, activateFlag: 0 }];
    const context = fixture(key, (url) => {
      if (url.pathname === '/gateway/proj/status') return { code: 0, result: statuses };
      expect(url.pathname).toBe('/gateway/jobBase/list');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        pageNum: '1',
        pageSize: '100',
        projectType: String(type),
      });
      return { code: 0, result: { rows: [], total: 0 } };
    });
    expect((await discover(key, context)).at(-1)).toMatchObject({
      coverage: 'complete',
      discoveredCount: 0,
    });
    statuses.length = 0;
    await expect(discover(key, context)).rejects.toMatchObject({ category: 'parse_changed' });
  });

  it('校招按实际页行数翻页，保留跨页重复的覆盖诊断', async () => {
    const key = 'lenovo.campus';
    const pages: string[] = [];
    const context = fixture(key, (url) => {
      const page = url.searchParams.get('pageNum') ?? '';
      pages.push(page);
      const ids = page === '1' ? Array.from({ length: 100 }, (_, i) => i + 1) : [100, 101];
      return {
        code: 0,
        result: { rows: ids.map((id) => ({ id, projectType: 1 })), total: 8 },
      };
    });
    const events = await discover(key, context);
    expect(pages).toEqual(['1', '2']);
    expect(events.at(-1)).toMatchObject({
      coverage: 'complete',
      discoveredCount: 101,
      diagnostics: { duplicateIds: 1, absenceReliable: false },
    });
  });

  it('接口错误、缺少列表和错误的职位编号均不可当作空项目', async () => {
    const key = 'lenovo.intern';
    for (const body of [
      { code: 1, result: { total: 0, rows: [] } },
      { code: 0, result: { total: 0 } },
      { code: 0, result: { total: 1, rows: [{ id: null, projectType: 2 }] } },
    ]) {
      const context = fixture(key, () => body);
      await expect(discover(key, context)).rejects.toMatchObject({
        category: 'parse_changed',
      });
    }
  });

  it.each(projects)('%s 详情身份、上下线及多选字典', async (key, type, category) => {
    const { adapter } = registry.resolve(key, {});
    const row = {
      id: 123,
      jobId: null,
      projectType: type,
      jobName: '质量管理',
      typeName: '供应链管理类',
      firstDeptId: 'Global Supply Chain HQ,China Geo',
      workPlace: '5,1',
      educationRequired: '2',
      jobDuties: '<p>生产管理</p>',
      jobRequirement: '<p>质量工程经验</p>',
      publishFlag: 1,
      activateFlag: 1,
    };
    let dictionaryRequests = 0;
    const context = fixture(key, (url) => {
      if (url.pathname === '/gateway/sysDict/all') {
        dictionaryRequests++;
        return {
          code: 0,
          result: [
            {
              dictCode: 'city_portal',
              children: [
                { dictValue: 1, dictName: '北京' },
                { dictValue: 5, dictName: '深圳' },
              ],
            },
            { dictCode: 'education', children: [{ dictValue: 2, dictName: '本科' }] },
          ],
        };
      }
      expect(url.pathname).toBe('/gateway/jobBase/list');
      if (!url.searchParams.has('pageNum')) expect(url.search).toBe('?jobId=123');
      return { code: 0, result: { rows: [row], total: 1 } };
    });
    const [first] = await discover(key, context);
    if (first?.type !== 'job' || !adapter.fetchDetail) throw new Error('缺少联想职位或详情');
    const discovered = first.job;
    const detail = await adapter.fetchDetail(discovered, context);
    expect(detail).toMatchObject({ locations: ['深圳', '北京'] });
    const { job } = await adapter.normalize({ discovered, detail }, context);
    expect(job).toMatchObject({
      externalJobId: '123',
      detailUrl: 'https://talent.lenovo.com.cn/position/detail?id=123',
      recruitmentCategory: category,
      department: 'Global Supply Chain HQ,China Geo',
      locations: ['北京', '深圳'],
      educationText: '本科',
      jobFamily: '质量',
      description: '生产管理\n\n质量工程经验',
    });
    row.firstDeptId = '1,2';
    row.jobDuties = '<p>暂无</p>';
    row.jobRequirement = '<p><br></p>';
    expect(await adapter.fetchDetail(discovered, context)).toMatchObject({
      department: null,
      missingOfficialBody: true,
    });
    expect(dictionaryRequests).toBe(1);
    row.workPlace = '34';
    await expect(adapter.fetchDetail(discovered, context)).rejects.toMatchObject({
      category: 'parse_changed',
    });
    row.publishFlag = 0;
    await expect(adapter.fetchDetail(discovered, context)).rejects.toMatchObject({
      category: 'not_found',
      closedJobId: '123',
    });
    row.id++;
    await expect(adapter.fetchDetail(discovered, context)).rejects.toMatchObject({
      category: 'parse_changed',
      closedJobId: null,
    });
    row.id--;
    row.projectType = type === 1 ? 2 : 1;
    await expect(adapter.fetchDetail(discovered, context)).rejects.toMatchObject({
      category: 'parse_changed',
    });
    await expect(discover(key, context)).rejects.toMatchObject({ category: 'parse_changed' });
  });
});

const filters = `<select><option value="12016619" selected="1">China</option></select>
  <select><option value="327883" selected="1">社会招聘</option></select>`;

/** 全球站基本信息与职位正文独立，其他栏目不能误入职位描述。 */
function socialDetail(title: string, area: string): string {
  return `<meta property="og:url" content="${detailBase}test/99">
    <h2 class="banner__text__title">${title}</h2>
    <div class="article__content__view__field">国家/地区: 中国</div>
    <div class="article__content__view__field">市: 深圳（Shenzhen）</div>
    <div class="article__content__view__field">工作领域: ${area}</div>
    <article class="article--details"><h3>公司介绍</h3>无关文字</article>
    <article class="article--details"><h3>职位描述和要求</h3><p>负责项目交付</p></article>`;
}

describe('联想全球站中国社招（CEH-002、CEH-003）', () => {
  it('按官网下一页链接而非参考总数翻页，跨页重复编号只发布一次', async () => {
    const key = 'lenovo.social';
    const context = fixture(key, (url) => {
      const offset = Number(url.searchParams.get('jobOffset'));
      expect(url.href).toBe(socialUrl + '&jobOffset=' + String(offset));
      const cards = Array.from({ length: offset ? 2 : 10 }, (_, i) => {
        const id = String(offset ? i + 10 : i + 1);
        return `<article class="article--result"><h3><a href="${detailBase}test/${id}">职位</a></h3></article>`;
      });
      const next = `<a class="paginationNextLink" href="${socialUrl}&jobOffset=10"></a>`;
      return (
        filters +
        cards.join('') +
        `<div class="list-controls__text__legend">${offset ? '11-12' : '1-10'} / 10 jobs</div>` +
        (offset ? '' : next)
      );
    });
    const events = await discover(key, context);
    expect(events.at(-1)).toMatchObject({
      coverage: 'complete',
      pages: 2,
      discoveredCount: 11,
      diagnostics: { duplicateIds: 1, absenceReliable: false },
    });
  });

  it('零结果须有唯一无链接占位，错误类别、错误地区和非首空页都无法覆盖', () => {
    const html =
      filters +
      '<div class="list-controls__text__legend"></div>' +
      '<article class="article--result"><h3>没有找到职位</h3></article>';
    expect(readSocialPage(html, 1)).toEqual({ records: [], total: 0, hasNext: false });
    expect(() => readSocialPage(html.replace('327883', '327884'), 1)).toThrow();
    expect(() => readSocialPage(html.replace('China', 'Japan'), 1)).toThrow();
    expect(() => readSocialPage(html.replace('没有找到职位', '暂时不可用'), 1)).toThrow();
    expect(() => readSocialPage(html, 2)).toThrow();
  });

  it.each([
    ['高级客户经理', 'Sales', '销售'],
    ['Specialist', 'Accounting/Finance', '职能'],
    ['Specialist', 'Marketing', '市场'],
    ['Specialist', 'Services', 'Specialist'],
    ['Specialist', 'Hardware Engineering', 'Specialist'],
    ['Specialist', 'Research/Development', '研发'],
    ['Specialist', 'Research/Development Sales', 'Specialist'],
    ['硬件测试工程师', 'Software Engineering', '硬件测试工程师'],
    ['算法工程师', 'Product Management', '算法工程师'],
  ])('%s 按标题优先、领域 %s 精确兜底', (title, area, taxonomyText) => {
    const html = socialDetail(title, area);
    expect(readSocialDetail(html, '99')).toMatchObject({
      externalJobId: '99',
      detailUrl: detailBase + '99',
      recruitmentCategory: 'social',
      taxonomyText,
      description: '负责项目交付',
      locations: ['深圳'],
    });
  });

  it('拒绝串号、跨站或境外详情，原文为空时不使用其他栏目填补', () => {
    const html = socialDetail('算法工程师', 'Research/Development');
    expect(() => readSocialDetail(html, '98')).toThrow();
    expect(() => readSocialDetail(html.replace('jobs.lenovo.com', 'example.org'), '99')).toThrow();
    expect(() => readSocialDetail(html.replace('中国', '日本'), '99')).toThrow();
    expect(readSocialDetail(html.replace('负责项目交付', ''), '99')).toMatchObject({
      missingOfficialBody: true,
    });
  });
});
