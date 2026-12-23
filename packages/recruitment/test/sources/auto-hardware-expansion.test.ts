import { parseId } from '@jobhunter/common/domain';
import type { NormalizedJob } from '@jobhunter/recruitment/domain';
import type {
  DiscoveredJob,
  DiscoverContext,
  DiscoveryEvent,
  SourceHttpRequest,
  SourceHttpResponse,
} from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it } from 'vitest';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { manufacturingFixtures as f } from '../fixtures/smart-manufacturing.js';

const { registry } = createFirstPartySourceComposition();

/** 合成响应只复用公开字段，真实注册键必须独立命中目标公司。 */
function fixture(
  key: string,
  respond?: (request: SourceHttpRequest) => unknown,
): DiscoverContext<unknown> {
  return {
    companyId: parseId('018f0000-0000-7000-8000-000000000817', 'Company'),
    sourceId: parseId('018f0000-0000-7000-8000-000000008171', 'JobSource'),
    config: registry.resolve(key, {}).config,
    requestId: 'hardware-sample',
    signal: new AbortController().signal,
    timeoutMs: 1000,
    cursor: null,
    http: {
      request<T>(request: SourceHttpRequest): Promise<SourceHttpResponse<T>> {
        if (!respond) throw new Error('飞书不应走单独的 HTTP 接口');
        expect(request.sourceKey).toBe(key);
        return Promise.resolve({
          status: 200,
          headers: new Headers(),
          url: request.url,
          body: respond(request) as T,
        });
      },
    },
  };
}

/** 收集完整分页和归一化结果，同时检查分流后的终态计数。 */
async function collect(key: string, ctx: DiscoverContext<unknown>): Promise<NormalizedJob[]> {
  const { adapter } = registry.resolve(key, {});
  const jobs: DiscoveredJob[] = [];
  let complete: Extract<DiscoveryEvent, { type: 'complete' }> | undefined;
  for await (const event of adapter.discover(ctx)) {
    if (event.type === 'job') jobs.push(event.job);
    if (event.type === 'complete') complete = event;
  }
  expect(complete).toMatchObject({ coverage: 'complete', discoveredCount: jobs.length });
  const normalized = await Promise.all(
    jobs.map((discovered) => adapter.normalize({ discovered, detail: null }, ctx)),
  );
  return normalized.map((row) => row.job);
}

/** 多条同名职位按不同官网 ID、项目和用工形式分流。 */
function beisenRow(index: number, CategoryId: string, Kind: string): typeof f.beisen {
  return { ...f.beisen, Id: f.id.slice(0, -4) + String(index).padStart(4, '0'), CategoryId, Kind };
}

describe('汽车电子和智能硬件招聘分区（AME-001、AME-004）', () => {
  it.each([
    ['leapmotor.intern', ['3', '4'], ['intern', '4'], 'internship'],
    ['leapmotor.campus', ['2'], ['campus'], 'campus'],
    ['leapmotor.social', ['1', '5'], ['social', '5'], 'social'],
  ] as const)('%s 青苗计划和智驾专项保留原项目详情', async (key, categories, routes, type) => {
    const rows = categories.map((id, index) => beisenRow(index, id, '全职'));
    const ctx = fixture(key, (request) => {
      const body: unknown = JSON.parse(request.body ?? '{}');
      expect(body).toMatchObject({
        Category: categories,
        PortalId: '325fe107-c882-4ea9-8b3a-1fa2268c80ef',
      });
      if (request.url.endsWith('/GetJobAdSearchConditions'))
        return {
          Code: 200,
          Data: [
            {
              Name: '职位类型',
              Value: 'ClassificationOne',
              Data: [
                { Value: 21, Text: '智驾算法类' },
                { Value: 15, Text: '软件开发类' },
              ],
            },
          ],
        };
      expect(body).toMatchObject({ PageSize: 100, ClassificationOne: [21, 15] });
      return { Code: 200, Count: rows.length, Data: rows };
    });
    const jobs = await collect(key, { ...ctx, categoryIds: ['智驾算法类', '软件开发类'] });
    expect(jobs.map((job) => job.detailUrl)).toEqual(
      rows.map(
        (row, i) => `https://leapmotor.zhiye.com/${String(routes[i])}/detail?jobAdId=${row.Id}`,
      ),
    );
    expect(jobs.every((job) => job.recruitmentCategory === type)).toBe(true);
  });

  it('追觅首个整页无实习仍继续翻页，按两种来源栏目还原详情', async () => {
    const key = 'dreame.intern';
    const first = Array.from({ length: 100 }, (_, index) => beisenRow(index, '1', '全职'));
    const second = [beisenRow(101, '1', '实习'), beisenRow(102, '2', '实习')] as const;
    let page = 0;
    const ctx = fixture(key, (request) => {
      const body: unknown = JSON.parse(request.body ?? '{}');
      expect(body).toMatchObject({
        Category: ['1', '2'],
        PageIndex: page,
        PageSize: 100,
        PortalId: '6737d87f-a9a5-4739-936a-d47eb82f90d8',
      });
      return {
        Code: 200,
        Count: first.length + second.length,
        Data: page++ === 0 ? first : second,
      };
    });
    const jobs = await collect(key, ctx);
    expect(jobs.map((job) => job.detailUrl)).toEqual([
      'https://dreame.zhiye.com/social/detail?jobAdId=' + second[0].Id,
      'https://dreame.zhiye.com/campus/detail?jobAdId=' + second[1].Id,
    ]);
    expect(jobs.map((job) => job.recruitmentCategory)).toEqual(['internship', 'internship']);
    expect(registry.resolve(key, {}).adapter.categoryId).toBeUndefined();
  });

  it.each([20, 240])('北森官网报 %i 条时仍按实收列表确认覆盖', async (total) => {
    const key = 'leapmotor.campus';
    const rows = Array.from({ length: 111 }, (_, index) => beisenRow(index, '2', '全职'));
    let pageIndex = 0;
    const ctx = fixture(key, (request) => {
      expect(JSON.parse(request.body ?? '{}')).toMatchObject({
        PageIndex: pageIndex,
        PageSize: 100,
      });
      const start = pageIndex++ * 100;
      return { Code: 200, Count: total, Data: rows.slice(start, start + 100) };
    });
    const { adapter } = registry.resolve(key, {});
    const events: DiscoveryEvent[] = [];
    for await (const event of adapter.discover(ctx)) events.push(event);
    expect(events.filter((event) => event.type === 'job')).toHaveLength(111);
    expect(events.at(-1)).toMatchObject({
      type: 'complete',
      coverage: 'complete',
      pages: 2,
      discoveredCount: 111,
      diagnostics: {
        reason: null,
        expectedCount: total,
        absenceReliable: false,
      },
    });
  });

  it.each([
    ['dreame.campus', '2', 'campus'],
    ['dreame.social', '1', 'social'],
  ] as const)('%s 不重复收入实习，未知用工形式不允许确认覆盖', async (key, id, type) => {
    const rows = [beisenRow(1, id, '实习'), beisenRow(2, id, '全职'), beisenRow(3, id, '兼职')];
    const ctx = fixture(key, () => ({ Code: 200, Count: rows.length, Data: rows }));
    const jobs = await collect(key, ctx);
    expect(jobs.map((job) => job.recruitmentCategory)).toEqual([type, type]);
    rows.push(beisenRow(4, id, '未知'));
    await expect(collect(key, ctx)).rejects.toMatchObject({ category: 'parse_changed' });
  });

  it.each([
    ['hesai.intern', '073183', '202'],
    ['hesai.intern.social', 'index', '301'],
    ['hesai.campus', '229043', '201'],
    ['hesai.social', 'index', '101'],
    ['bambulab.intern', 'campus', '202'],
    ['bambulab.intern.social', 'experienced', '301'],
    ['bambulab.campus', 'campus', '201'],
    ['bambulab.social', 'experienced', '101'],
  ] as const)('%s 按飞书性质分流并区分职能和行业类别', async (key, portal, type) => {
    const bambu = key.startsWith('bambulab.');
    const host = bambu ? 'bambulab' : 'kwh0jtf778';
    const root = `https://${host}.jobs.feishu.cn/${portal}/position`;
    const secondary = key === 'hesai.campus' ? '073183' : key === 'hesai.intern' ? '229043' : '';
    const other = `https://${host}.jobs.feishu.cn/${secondary}/position`;
    let requests = 0;
    const jobs = await collect(key, {
      ...fixture(key),
      ...(bambu ? { categoryIds: ['7212837714767989024'] } : {}),
      page: {
        snapshot: () => Promise.reject(new Error('不能使用网页快照')),
        collect(request) {
          const query = bambu ? '?functionCategory=7212837714767989024' : '';
          const site = requests++ === 0 ? root : other;
          expect(request.url).toBe(site + '/list' + query);
          expect(request.pageSize).toBe(100);
          const social = portal === 'index' || portal === 'experienced';
          const parent = social ? { id: '1', name: '社招' } : { id: '2', name: '校招' };
          const records = [
            { id: social ? '301' : '202', name: '实习', parent },
            { id: social ? '101' : '201', name: '全职', parent },
          ].map((nature) => ({
            ...f.insta360,
            id: '990' + nature.id,
            detailUrl: site + '/990' + nature.id + '/detail',
            recruit_type: nature,
            job_category: { id: '21', name: '工业自动化' },
            job_function: { id: '7212837714767989024', name: '测试' },
          }));
          // 禾赛的第二个门户同时含有重复和独有的职位，身份去重后保留实际详情路径。
          const shared = records.find((record) => record.recruit_type.id === type);
          if (site === other && shared)
            records.push({ ...shared, id: '991', detailUrl: site + '/991/detail' });
          return Promise.resolve({
            coverage: 'complete',
            pages: [{ page: 1, url: request.url, records, total: records.length, capturedAt: 1 }],
          });
        },
      },
    });
    expect(jobs.map((job) => job.detailUrl)).toEqual([
      root + '/990' + type + '/detail',
      ...(secondary ? [other + '/991/detail'] : []),
    ]);
  });
});
