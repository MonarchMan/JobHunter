import { parseId } from '@jobhunter/common/domain';
import {
  AdapterRegistry,
  type DiscoverContext,
  type DiscoveryEvent,
  type SourceHttpRequest,
  type SourceHttpResponse,
} from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it } from 'vitest';
import { companySourceMember } from '../../src/sources/companies/honor/catalog.js';
import { createDayeeRuntime } from '../../src/sources/shared/dayee/runtime.js';

const registry = new AdapterRegistry();
for (const register of Object.values(createDayeeRuntime(companySourceMember).adapters))
  register(registry);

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
  const source = companySourceMember.catalog
    .flatMap((entry) => entry.sources)
    .find((entry) => entry.adapterKey === key);
  if (!source) throw new Error('缺少荣耀招聘分区');
  return {
    companyId: parseId('018f0000-0000-7000-8000-000000000801', 'Company'),
    sourceId: parseId(source.id, 'JobSource'),
    config: registry.resolve(key, {}).config,
    requestId: 'honor-fixture',
    signal: new AbortController().signal,
    timeoutMs: 1000,
    cursor: null,
    http: {
      request: <T>(request: SourceHttpRequest) =>
        Promise.resolve({
          status: 200,
          url: request.url,
          headers: new Headers(),
          body: { state: '200', type: 'success', data: data(request) },
        } as SourceHttpResponse<T>),
    },
  };
}

/** 保留完整分页终态，不能只看第一条记录。 */
async function discover(key: string, context: DiscoverContext<unknown>): Promise<DiscoveryEvent[]> {
  const events = [];
  for await (const event of registry.resolve(key, {}).adapter.discover(context)) events.push(event);
  return events;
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
    const [first, , done] = await discover(key, {
      ...ctx,
      categoryIds: ['0/1227/10002', '0/1227/37850532'],
    });
    expect(done).toMatchObject({ coverage: 'complete', discoveredCount: 1 });
    if (first?.type !== 'job' || !adapter.fetchDetail) throw new Error('缺少荣耀列表或详情');
    const discovered = first.job;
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
    expect((await discover(key, ctx)).at(-1)).toMatchObject({
      coverage: 'complete',
      discoveredCount: 0,
    });
  });
});
