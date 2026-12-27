import { describe, expect, it, vi } from 'vitest';
import type {
  SourcePageCollectionRequest,
  DiscoverContext,
} from '@jobhunter/recruitment/source-contracts';
import { offlineSources, samplePage } from './offline-http.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { manufacturingFixtures as f } from '../fixtures/smart-manufacturing.js';
import {
  collectBrowserList,
  type BrowserListPage,
} from '../../src/sources/catalog/browser-json.js';

const runtime = createFirstPartySourceComposition();
const { registry } = runtime;
const { context: fixture, discover, normalized } = offlineSources(runtime);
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
      expect(request.sourceKey).toBe(key);
      const body: unknown = JSON.parse(request.body ?? '{}');
      expect(body).toMatchObject({
        Category: categories,
        PortalId: '325fe107-c882-4ea9-8b3a-1fa2268c80ef',
      });
      expect(body).toMatchObject({ PageSize: 100, ClassificationOne: [21, 15] });
      return { Code: 200, Count: rows.length, Data: rows };
    });
    const jobs = await normalized(key, { ...ctx, categoryIds: ['21', '15'] }, false);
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
      expect(request.sourceKey).toBe(key);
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
    const jobs = await normalized(key, ctx, false);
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
      expect(request.sourceKey).toBe(key);
      expect(JSON.parse(request.body ?? '{}')).toMatchObject({
        PageIndex: pageIndex,
        PageSize: 100,
      });
      const start = pageIndex++ * 100;
      return { Code: 200, Count: total, Data: rows.slice(start, start + 100) };
    });
    const { jobs, complete } = await discover(key, ctx);
    expect(jobs).toHaveLength(111);
    expect(complete).toMatchObject({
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
    const jobs = await normalized(key, ctx, false);
    expect(jobs.map((job) => job.recruitmentCategory)).toEqual([type, type]);
    rows.push(beisenRow(4, id, '未知'));
    await expect(normalized(key, ctx, false)).rejects.toMatchObject({ category: 'parse_changed' });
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
    const jobs = await normalized(key, {
      ...fixture(key),
      ...(bambu ? { categoryIds: ['7212837714767989024'] } : {}),
      page: samplePage((request) => {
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
        return records;
      }),
    });
    expect(jobs.map((job) => job.detailUrl)).toEqual([
      root + '/990' + type + '/detail',
      ...(secondary ? [other + '/991/detail'] : []),
    ]);
  });
});

/** 对需要详情回查的门户同时核对职位性质和官网地址。 */
async function jobs(key: string, ctx: DiscoverContext<unknown>): Promise<string[]> {
  return (await normalized(key, ctx)).map((job) =>
    [job.recruitmentCategory, job.detailUrl].join(' '),
  );
}
/** 官网总数仅作参考，故意与样本数量不同，实际编号覆盖完整即可。 */
function page(items: readonly unknown[]): BrowserListPage {
  return { items: [...items], total: 99, limit: 100, offset: 0 };
}

describe('智能硬件招聘入口（AME-001、AME-004）', () => {
  it.each([
    ['anker.intern', 'campushirecn', '202', 'internship'],
    ['anker.intern.social', 'index', '301', 'internship'],
    ['anker.campus', 'campushirecn', '201', 'campus'],
    ['anker.social', 'index', '101', 'social'],
  ])('%s 按安克官网招聘性质分流，同名职位和门户名称不能代替性质', async (key, portal, id, type) => {
    const root = `https://anker-in.jobs.feishu.cn/${portal}/position`;
    const campus = portal === 'campushirecn';
    const rows = [
      { id: campus ? '202' : '301', name: '实习' },
      { id: campus ? '201' : '101', name: campus ? '正式' : '全职' },
    ].map((item) => ({
      ...f.insta360,
      id: item.id,
      recruit_type: {
        ...item,
        parent: { id: campus ? '2' : '1', name: campus ? '校招' : '社招' },
      },
    }));
    const ctx = fixture(key);
    const { categoryId } = registry.resolve(key, {}).adapter;
    if (campus) expect(categoryId?.({ job_category: { id: '79' } })).toBe('79');
    else expect(categoryId).toBeUndefined();
    const actual = await jobs(key, {
      ...ctx,
      ...(campus ? { categoryIds: ['79', '80'] } : {}),
      page: {
        snapshot: () => Promise.reject(new Error('不应读取快照')),
        collect(request) {
          expect(request.url).toBe(root + '/list' + (campus ? '?category=79%2C80' : ''));
          expect(request.feishuRecruitment).toBeUndefined();
          return collectBrowserList(request, page(rows), vi.fn(), () => request.url);
        },
      },
    });
    expect(actual).toEqual([`${type} ${root}/${id}/detail`]);
  });

  it.each([
    ['mammotion.intern.social', '301', '101', 'internship'],
    ['mammotion.social', '101', '301', 'social'],
  ])('%s 保留职能并核对招聘分区', async (key, selected, other, type) => {
    const root = 'https://mammotion.jobs.feishu.cn/social_recruitment/position';
    const rows = ['301', '101'].map((id) => ({
      ...f.insta360,
      id,
      job_function: { id: '45', name: '研发技术类' },
    }));
    const actual = await jobs(key, {
      ...fixture(key),
      categoryIds: ['45'],
      page: {
        snapshot: () => Promise.reject(new Error('不应读取快照')),
        collect(request) {
          expect(request.feishuRecruitment).toEqual({ selected, other });
          expect(request.url).toBe(root + '/list?functionCategory=45');
          return collectBrowserList(
            request,
            page([]),
            (_n, _i, id) => Promise.resolve(page(rows.filter((row) => !id || row.id === id))),
            () => request.url,
          );
        },
      },
    });
    expect(actual).toEqual([`${type} ${root}/${selected}/detail`]);
  });

  it.each([
    ['重叠', [{ id: '1' }, { id: '2' }]],
    ['缺失', []],
    ['类型冲突', [{ id: '2', recruit_type: { id: '101' } }]],
  ] as const)('飞书分区%s时不交付可导致下架的错误列表', async (_reason, selected) => {
    const request: SourcePageCollectionRequest = {
      sourceKey: 'mammotion.intern.social',
      requestId: 'fixture',
      signal: new AbortController().signal,
      timeoutMs: 1000,
      url: 'https://mammotion.jobs.feishu.cn/social_recruitment/position/list',
      allowedHosts: ['mammotion.jobs.feishu.cn'],
      listEndpointPath: '/api/v1/search/job/posts',
      maximumPages: 3,
      maximumResponseBytes: 1024,
      responseShape: 'ats-job-posts',
      feishuRecruitment: { selected: '301', other: '101' },
      onPage: vi.fn(),
    };
    const all = [{ id: '1' }, { id: '2' }];
    await expect(
      collectBrowserList(
        request,
        page(all),
        (_page, _offset, id) =>
          Promise.resolve(page(id === '301' ? selected : id ? all.slice(0, 1) : all)),
        () => request.url,
      ),
    ).rejects.toMatchObject({ category: 'parse_changed' });
    expect(request.onPage).not.toHaveBeenCalled();
  });

  it.each([
    ['intern', '3', 'internship'],
    ['campus', '2', 'campus'],
    ['social', '1', 'social'],
  ])('柏楚 %s 不按缺失的职类或工作城市提前缩小范围', async (channel, category, type) => {
    const key = 'fscut.' + channel;
    const job = f.beisen;
    const ctx = fixture(key, (request) => {
      expect(request.sourceKey).toBe(key);
      const body: unknown = JSON.parse(request.body ?? '{}');
      expect(body).toMatchObject({ Category: [category], PortalId: '' });
      expect(body).not.toHaveProperty('ClassificationOne');
      expect(body).not.toHaveProperty('LocId');
      return { Code: 200, Count: 1, Data: [{ ...job, CategoryId: category }] };
    });
    expect(await jobs(key, ctx)).toEqual([
      `${type} https://fscut.zhiye.com/${channel}/detail?jobAdId=${job.Id}`,
    ]);
  });
});

describe('工业控制与机器人招聘入口（AME-002、AME-004）', () => {
  it.each([
    ['supcon.intern', 'campus-recruitment/supcon/172631', '1', 'internship'],
    ['supcon.campus', 'campus-recruitment/supcon/172631', '2', 'campus'],
    ['supcon.social', 'social-recruitment/supcon/78261', '2', 'social'],
  ])('%s 只读取当前在用的 Moka 门户并按职位性质分流', async (key, path, selected, category) => {
    const base = `https://app.mokahr.com/${path}/#/`;
    const records = ['实习', '全职'].map((kind, index) => {
      const id = f.id.slice(0, -1) + String(index + 1);
      return {
        id,
        expandedCard: {
          title: '合成技术实习项目负责人',
          headers: [kind, '研发类', '杭州市'],
          url: base + 'job/' + id,
          description: '合成工业控制系统研发职责',
        },
      };
    });
    const result = await jobs(key, {
      ...fixture(key),
      page: samplePage((request) => {
        expect(request.url).toBe(base + 'jobs?page=1&pageSize=50');
        expect(request.mokaExpandedCards).toBe('headers');
        return records;
      }),
    });
    expect(result).toEqual([
      `${category} ${base}job/00000000-0000-4000-8000-00000000000${selected}`,
    ]);
  });

  it.each([
    ['mechmind', '', 0],
    ['efort', '研发类', 1],
    ['sany', '研发技术类', 6],
  ] as const)('%s 招聘类别、职位类型和用工性质独立判定', async (tenant, direction, id) => {
    const root = `https://${tenant}.zhiye.com`;
    for (const [channel, category, type] of [
      ['intern', '3', 'internship'],
      ['campus', '2', 'campus'],
      ['social', '1', 'social'],
    ] as const) {
      const key = `${tenant}.${channel}`;
      const job = {
        ...f.beisen,
        CategoryId: category,
        JobAdName: '合成工业检测应用实习生',
        Kind: channel === 'intern' ? '兼职' : '全职',
        ClassificationOne: direction,
      };
      const ctx = fixture(key, (request) => {
        expect(request.sourceKey).toBe(key);
        const body: unknown = JSON.parse(request.body ?? '{}');
        expect(body).toMatchObject({ Category: [category], PortalId: '' });
        expect(body).not.toHaveProperty('LocId');
        expect(request.url).toBe(root + '/api/Jobad/GetJobAdPageList');
        if (direction) expect(body).toMatchObject({ ClassificationOne: [id] });
        else expect(body).not.toHaveProperty('ClassificationOne');
        return { Code: 200, Count: 1, Data: [job] };
      });
      expect(await jobs(key, { ...ctx, categoryIds: [String(id)] })).toEqual([
        `${type} ${root}/${channel}/detail?jobAdId=${job.Id}`,
      ]);
    }
  });
});
