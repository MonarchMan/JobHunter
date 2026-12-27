import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import type {
  DiscoveryEvent,
  DiscoverContext,
  SourceHttpRequest,
} from '@jobhunter/recruitment/source-contracts';
import { createDayeeAdapter } from '../../src/sources/shared/dayee/adapter.js';
import type { RequiredJsonConfig } from '../../src/sources/shared/required-json/adapter.js';
import { companySourceMember } from '../../src/sources/companies/honor/catalog.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { sampleClient, offlineSources, readEvents } from './offline-http.js';

const runtime = createFirstPartySourceComposition();
const { registry } = runtime;
const offline = offlineSources(runtime);

const employer = { name: '样本组织', orgCode: '0/9' };
const adapter = createDayeeAdapter(
  { name: '样本', slug: 'example' },
  'social',
  {
    entryUrl: 'https://example.com/SUabc123/pb/interns.html',
    type: 12,
    postType: 'intern',
    employer,
  },
  'example.blue-collar',
);
const row = {
  postId: 'ab12',
  postName: '样本岗位',
  recruitType: 12,
  company: employer.name,
  workPlaceStr: null,
  workContent: '完成样本任务',
  serviceCondition: '',
};

/** 仅注入合成公开响应，保留真实的列表与详情解析和组织核对。 */
function context(
  data: (request: SourceHttpRequest) => unknown,
): DiscoverContext<RequiredJsonConfig> {
  return {
    companyId: parseId('018f0000-0000-7000-8000-000000000220', 'Company'),
    sourceId: parseId('018f0000-0000-7000-8000-000000000660', 'JobSource'),
    config: { maximumPages: 2 },
    requestId: 'fixture',
    cursor: null,
    timeoutMs: 1000,
    signal: new AbortController().signal,
    http: sampleClient((request) => ({ state: '200', type: 'success', data: data(request) })),
  };
}

/** 包含完整分页完成事件，失败的迭代向调用方传播。 */
function discover(
  ctx: DiscoverContext<RequiredJsonConfig>,
  source = adapter,
): Promise<DiscoveryEvent[]> {
  return readEvents(source.discover(ctx));
}

describe('大易企业分区与主体核对', () => {
  it.each([
    ['2026-09-16 09:00:50', '2026-10-03 00:12:34', Date.parse('2026-10-02T16:12:34Z')],
    ['2026-09-16 09:00:50', undefined, Date.parse('2026-09-16T01:00:50Z')],
    [null, '2026-02-30 09:00:50', null],
    [undefined, undefined, null],
  ])('大易按北京时间读取同一发布编号的列表 %s 与详情 %s', async (list, detail, expected) => {
    const key = 'cmschina.intern';
    const ctx = offline.context(key, (request) => ({
      state: '200',
      type: 'success',
      data: request.url.includes('listPositionDetail')
        ? { ...row, orgCode: '0', company: undefined, publishDate: detail }
        : {
            pageForm: {
              pageData: [{ ...row, orgCode: '0', publishDate: list }],
              pageSize: 15,
              currentPage: 1,
              dataCount: 1,
            },
          },
    }));
    expect(await offline.normalized(key, ctx)).toMatchObject([{ publishedAt: expected }]);
  });

  it('首次请求 100，按租户回显的 15 条继续分页', async () => {
    const sizes: string[] = [];
    const ctx = context((request) => {
      const params = new URLSearchParams(request.body);
      sizes.push(String(params.get('pageSize')));
      const currentPage = Number(params.get('currentPage'));
      const pageData = Array.from({ length: currentPage === 1 ? 15 : 1 }, (_, i) => ({
        ...row,
        postId: String(currentPage * 100 + i),
      }));
      return { pageForm: { currentPage, pageSize: 15, dataCount: 16, pageData } };
    });
    expect((await discover(ctx)).at(-1)).toMatchObject({
      coverage: 'complete',
      discoveredCount: 16,
    });
    expect(sizes).toEqual(['100', '15']);
  });
  it('大易保留组织与实习条件，列表证据足够时按标题和职类共同判断', async () => {
    const source = createDayeeAdapter({ slug: 'sample', name: '样本' }, 'intern', {
      entryUrl: 'https://example.com/SUabc123/pb/interns.html',
      type: 12,
      postType: 'intern',
      direction: 'postTypeCode',
      summaryFamily: 'postTypeName',
      employer,
    });
    const ctx = context((r) => {
      const params = new URLSearchParams(r.body);
      expect(params.get('postTypeCode')).toBe('0/1,0/2');
      expect(params.get('orgCode')).toBe(employer.orgCode);
      expect(params.get('recruitType')).toBe('12');
      return {
        pageForm: {
          currentPage: 1,
          pageSize: 12,
          dataCount: 1,
          pageData: [
            {
              ...row,
              postName: '测试工程师',
              postType: '0/2',
              postTypeName: '质量管理',
            },
          ],
        },
      };
    });
    const [event] = await discover({ ...ctx, categoryIds: ['0/1', '0/2'] }, source);
    if (event?.type !== 'job') throw new Error('未发现样本职位');
    expect(source.categoryId?.(event.job.raw)).toBe('0/2');
    expect(source.listFamily?.(event.job.raw)).toBe('测试');
  });
  it('未声明能力的同名入口忽略外部类别编码，不提前判断岗位方向', async () => {
    const source = createDayeeAdapter({ slug: 'atl', name: '样本' }, 'intern', {
      entryUrl: 'https://example.com/SUabc123/pb/interns.html',
      type: 12,
      postType: 'intern',
    });
    const ctx = context((r) => {
      expect(new URLSearchParams(r.body).has('postTypeCode')).toBe(false);
      return { pageForm: { currentPage: 1, pageSize: 12, dataCount: 1, pageData: [row] } };
    });
    const [event] = await discover({ ...ctx, categoryIds: ['0/1'] }, source);
    expect(event?.type).toBe('job');
    expect(source.categoryId).toBeUndefined();
    expect(source.listFamily).toBeUndefined();
  });
  it('新能源大易按官网职责和要求标记缺正文，同时识别既有详情缓存中的原包装', async () => {
    const source = createDayeeAdapter(
      { name: '样本', slug: 'example' },
      'social',
      {
        entryUrl: 'https://example.com/SUabc123/pb/social.html',
        type: 12,
        postType: 'intern',
        employer,
      },
      'example.social',
      true,
    );
    if (!source.fetchDetail) throw new Error('Missing detail fetcher');
    const discovered = {
      externalJobId: row.postId,
      sourceUrl: 'https://example.com/detail/ab12',
      raw: { id: row.postId, category: 'social' },
    };
    const ctx = context(() => ({ ...row, workContent: '1、\n2、', serviceCondition: '无' }));
    const fresh = await source.fetchDetail(discovered, ctx);
    expect(fresh.missingOfficialBody).toBe(true);
    const { missingOfficialBody, ...cached } = fresh;
    expect(missingOfficialBody).toBe(true);
    expect((await source.normalize({ discovered, detail: cached }, ctx)).missingOfficialBody).toBe(
      true,
    );
    for (const description of ['3-5 年', '10%', '无经验要求', '检测分析', '详见岗位说明书']) {
      const meaningful = {
        ...cached,
        description: `招聘主体：样本组织\n\n工作职责\n/\n\n任职要求\n${description}`,
      };
      expect(
        (await source.normalize({ discovered, detail: meaningful }, ctx)).missingOfficialBody,
      ).toBeUndefined();
    }
    expect(
      (await adapter.normalize({ discovered, detail: cached }, ctx)).missingOfficialBody,
    ).toBeUndefined();
  });
  it('集团按组织路径接收子公司，并拒绝数字前缀相同的兄弟组织', async () => {
    const group = createDayeeAdapter({ name: '样本', slug: 'example' }, 'social', {
      entryUrl: 'https://example.com/SUabc123/pb/interns.html',
      type: 12,
      postType: 'intern',
      employer: { ...employer, includeDescendants: true },
    });
    const children = (orgCode: string): DiscoverContext<RequiredJsonConfig> =>
      context(() => ({
        pageForm: {
          currentPage: 1,
          pageSize: 12,
          dataCount: 1,
          pageData: [{ ...row, company: '子公司', orgCode }],
        },
      }));
    expect((await discover(children('0/9/31'), group)).at(-1)).toMatchObject({
      coverage: 'complete',
      discoveredCount: 1,
    });
    await expect(discover(children('0/91/31'), group)).rejects.toThrow(/employer/);
  });
  it('将租户蓝领分区归社招，空地点和合填正文均可归一化', async () => {
    const ctx = context((request) => {
      expect(request.sourceKey).toBe('example.blue-collar');
      if (request.url.includes('listPositionDetail')) return row;
      expect(new URLSearchParams(request.body).get('orgCode')).toBe(employer.orgCode);
      return { pageForm: { currentPage: 1, pageSize: 12, dataCount: 9, pageData: [row] } };
    });
    const events = await discover(ctx);
    const event = events.find((value) => value.type === 'job');
    if (event?.type !== 'job' || !adapter.fetchDetail) throw new Error('Missing discovery.');
    const detail = await adapter.fetchDetail(event.job, ctx);
    expect(detail).toMatchObject({
      externalJobId: row.postId,
      recruitmentCategory: 'social',
      locations: [],
    });
    expect(detail.description).toContain(row.workContent);
    expect(detail.description).not.toContain('任职要求');
    expect(events.at(-1)).toMatchObject({ coverage: 'complete', discoveredCount: 1 });
    await expect(
      adapter.fetchDetail(
        event.job,
        context(() => ({ ...row, company: '另一主体' })),
      ),
    ).rejects.toThrow(/employer/);
    await expect(
      adapter.fetchDetail(
        event.job,
        context(() => ({ ...row, workContent: '' })),
      ),
    ).rejects.toThrow(/description/);
  });
  it.each(['0', '0/9'])('详情缺主体时按组织路径 %s 核对职位、主体和招聘类别', async (orgCode) => {
    const source = createDayeeAdapter({ name: '样本', slug: 'example' }, 'intern', {
      entryUrl: 'https://example.com/SUabc123/pb/interns.html',
      type: 12,
      postType: 'intern',
    });
    const listed = { ...row, orgCode };
    const ctx = context(() => ({
      pageForm: { currentPage: 1, pageSize: 12, dataCount: 1, pageData: [listed] },
    }));
    const [event] = await discover(ctx, source);
    if (event?.type !== 'job' || !source.fetchDetail) throw new Error('缺少列表或详情');
    const detail = { ...listed, company: undefined };
    const found = await source.fetchDetail(
      event.job,
      context(() => detail),
    );
    expect(found.description).toContain('招聘主体：样本组织');
    expect(found.provenance?.description).toContain('list.company');
    for (const changes of [
      { postId: 'ab13' },
      { orgCode: undefined },
      { orgCode: '0/91' },
      { recruitType: 2 },
    ]) {
      await expect(
        source.fetchDetail(
          event.job,
          context(() => ({ ...detail, ...changes })),
        ),
      ).rejects.toMatchObject({ category: 'parse_changed' });
    }
  });
  it('零页码零容量可确认有效空列表，总数仅作参考，携带职位则报告结构异常', async () => {
    const empty = { currentPage: 0, pageSize: 0, dataCount: 0, pageData: [] };
    expect((await discover(context(() => ({ pageForm: empty })))).at(-1)).toMatchObject({
      coverage: 'complete',
      discoveredCount: 0,
    });
    const mismatch = context(() => ({ pageForm: { ...empty, dataCount: 1 } }));
    expect((await discover(mismatch)).at(-1)).toMatchObject({
      coverage: 'complete',
      diagnostics: { expectedCount: 1, absenceReliable: false },
    });
    expect(await adapter.healthCheck(mismatch)).toMatchObject({ status: 'healthy' });
    await expect(
      discover(context(() => ({ pageForm: { ...empty, pageData: [row] } }))),
    ).rejects.toThrow();
  });
});

/** 直接使用官网入口公布的四个套件作独立预期，避免应届生空列表掩盖博士生入口遗漏。 */
const sites = [
  ['honor.intern', 'SU61b9b9992f9d24431f5050a5', 'interns', 12, 'intern', 'internship'],
  ['honor.campus', 'SU60eea919bef57c1023f6fe78', 'school', 1, 'campus', 'campus'],
  ['honor.phd', 'SU60eea1aa0dcad47a7e1ce1ed', 'school', 1, 'campus', 'campus'],
  ['honor.social', 'SU5ff669649b0d78e6f4296c9a', 'social', 2, 'society', 'social'],
] as const;

/** 合成样本保留官网分区、部门和多城市字段，标题不提供实习或应届生提示。 */
function fixture(
  key: string,
  data: (request: SourceHttpRequest) => unknown,
): DiscoverContext<unknown> {
  return offline.context(key, (request) => ({
    state: '200',
    type: 'success',
    data: data(request),
  }));
}

describe('荣耀官网招聘分区（CEH-002）', () => {
  it.each(sites)('%s 按官网套件核对列表、类别、详情及正文', async (...args) => {
    const [key, suite, route, type, postType, category] = args;
    const { metadata, adapter } = registry.resolve(key, {});
    const origin = 'https://career.honor.com';
    const entry = origin + '/' + suite + '/pb/';
    expect(metadata.canonicalEntryUrl).toBe(entry + route + '.html');
    const row = {
      postId: 'ab1234',
      postName: '软件开发工程师',
      postType: '0/1227/10002',
      postTypeName: '研发类',
      recruitType: type,
      company: '研发部',
      workPlaceStr: '北京市、深圳市',
      workContent: '开发和维护系统',
      serviceCondition: '',
    };
    const ctx = fixture(key, (request) => {
      const path = new URL(request.url).pathname;
      const params = new URLSearchParams(request.body);
      expect(request.sourceKey).toBe(key);
      if (path === '/wecruit/positionInfo/listPositionDetail/' + suite) {
        expect(params.get('postId')).toBe(row.postId);
        return row;
      }
      expect(path).toBe('/wecruit/positionInfo/listPosition/' + suite);
      expect(Object.fromEntries(params)).toEqual({
        isFrompb: 'true',
        recruitType: String(type),
        currentPage: '1',
        pageSize: '100',
        postTypeCode: '0/1227/10002,0/1227/37850532',
      });
      return { pageForm: { currentPage: 1, pageSize: 15, dataCount: 1, pageData: [row] } };
    });
    const { jobs, complete: done } = await offline.discover(key, {
      ...ctx,
      categoryIds: ['0/1227/10002', '0/1227/37850532'],
    });
    expect(done).toMatchObject({ coverage: 'complete', discoveredCount: 1 });
    const [discovered] = jobs;
    if (!discovered || !adapter.fetchDetail) throw new Error('缺少荣耀列表或详情');

    expect(adapter.categoryId?.(discovered.raw)).toBe('0/1227/10002');
    const detail = await adapter.fetchDetail(discovered, ctx);
    const normalized = await adapter.normalize({ discovered, detail }, ctx);
    expect(normalized.job).toMatchObject({
      externalJobId: 'ab1234',
      detailUrl: entry + 'posDetail.html?postId=ab1234&postType=' + postType,
      recruitmentCategory: category,
      locations: ['北京市', '深圳市'],
    });
    row.workContent = '暂无';
    const empty = await adapter.fetchDetail(discovered, ctx);
    expect(await adapter.normalize({ discovered, detail: empty }, ctx)).toMatchObject({
      missingOfficialBody: true,
    });
    const invalid = fixture(key, () => ({ ...row, recruitType: 99 }));
    await expect(adapter.fetchDetail(discovered, invalid)).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });

  it('应届生零结果只证明本套件为空，博士生仍有独立可调度的物理来源', async () => {
    const campus = companySourceMember.catalog.find(({ channel }) => channel.type === 'campus');
    expect(campus?.sources.map((source) => source.adapterKey)).toEqual([
      'honor.campus',
      'honor.phd',
    ]);
    const key = 'honor.campus';
    const ctx = fixture(key, () => ({
      pageForm: { currentPage: 0, pageSize: 0, dataCount: 0, pageData: [] },
    }));
    expect((await offline.discover(key, ctx)).complete).toMatchObject({
      coverage: 'complete',
      discoveredCount: 0,
    });
  });
});
