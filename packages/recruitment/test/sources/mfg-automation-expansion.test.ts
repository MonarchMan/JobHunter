import { parseId } from '@jobhunter/common/domain';
import type {
  DiscoverContext,
  SourceHttpRequest,
  SourceHttpResponse,
  SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it, vi } from 'vitest';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { smartManufacturingIndustryPackage } from '../../src/sources/catalog/industries/smart-manufacturing.js';
import {
  collectBrowserList,
  type BrowserListPage,
} from '../../src/sources/catalog/browser-json.js';
import { manufacturingFixtures } from '../fixtures/smart-manufacturing.js';

const { registry, catalog } = createFirstPartySourceComposition([
  smartManufacturingIndustryPackage,
]);

/** 通过真实行业装配入口回放合成样本，禁止意外请求网络。 */
function fixture(key: string, reply?: (q: SourceHttpRequest) => unknown): DiscoverContext<unknown> {
  const entry = catalog.find((item) => item.sources.some((s) => s.adapterKey === key));
  const source = entry?.sources.find((s) => s.adapterKey === key);
  if (!entry || !source) throw new Error('未注册的招聘入口');
  return {
    companyId: parseId(entry.company.id, 'Company'),
    sourceId: parseId(source.id, 'JobSource'),
    config: registry.resolve(key, {}).config,
    requestId: 'automation-fixture',
    timeoutMs: 1000,
    signal: new AbortController().signal,
    cursor: null,
    http: {
      request<T>(request: SourceHttpRequest): Promise<SourceHttpResponse<T>> {
        if (!reply) throw new Error('意外的 HTTP 请求');
        return Promise.resolve({
          status: 200,
          url: request.url,
          headers: new Headers(),
          body: reply(request) as T,
        });
      },
    },
  };
}

/** 完整消费发现事件，既检查分区也校验规范化后的招聘性质。 */
async function jobs(key: string, ctx: DiscoverContext<unknown>): Promise<string[]> {
  const { adapter } = registry.resolve(key, {});
  const seen: string[] = [];
  for await (const event of adapter.discover(ctx)) {
    if (event.type === 'complete') expect(event.coverage).toBe('complete');
    if (event.type !== 'job') continue;
    const detail = adapter.fetchDetail ? await adapter.fetchDetail(event.job, ctx) : null;
    const { job } = await adapter.normalize({ discovered: event.job, detail }, ctx);
    seen.push([job.recruitmentCategory, job.detailUrl].join(' '));
  }
  return seen;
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
      ...manufacturingFixtures.insta360,
      id: item.id,
      recruit_type: {
        ...item,
        parent: { id: campus ? '2' : '1', name: campus ? '校招' : '社招' },
      },
    }));
    const ctx = fixture(key);
    expect(registry.resolve(key, {}).adapter.categoryId).toBeUndefined();
    const actual = await jobs(key, {
      ...ctx,
      page: {
        snapshot: () => Promise.reject(new Error('不应读取快照')),
        collect(request) {
          expect(request.url).toBe(root + '/list');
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
      ...manufacturingFixtures.insta360,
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
    const job = manufacturingFixtures.beisen;
    const ctx = fixture(key, (request) => {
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
      const id = manufacturingFixtures.id.slice(0, -1) + String(index + 1);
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
      page: {
        snapshot: () => Promise.reject(new Error('不应读取快照')),
        collect(request) {
          expect(request.url).toBe(base + 'jobs?page=1&pageSize=50');
          expect(request.mokaExpandedCards).toBe('headers');
          return Promise.resolve({
            coverage: 'complete',
            pages: [
              { page: 1, url: request.url, capturedAt: 0, total: 2, hasNext: false, records },
            ],
          });
        },
      },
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
        ...manufacturingFixtures.beisen,
        CategoryId: category,
        JobAdName: '合成工业检测应用实习生',
        Kind: channel === 'intern' ? '兼职' : '全职',
        ClassificationOne: direction,
      };
      const ctx = fixture(key, (request) => {
        const body: unknown = JSON.parse(request.body ?? '{}');
        expect(body).toMatchObject({ Category: [category], PortalId: '' });
        expect(body).not.toHaveProperty('LocId');
        if (direction && request.url.endsWith('/GetJobAdSearchConditions')) {
          expect(body).toMatchObject({ displayFilters: ['ClassificationOne'] });
          return {
            Code: 200,
            Data: [
              {
                Name: '职位类型',
                Value: 'ClassificationOne',
                Data: [{ Text: direction, Value: id }],
              },
            ],
          };
        }
        expect(request.url).toBe(root + '/api/Jobad/GetJobAdPageList');
        if (direction) expect(body).toMatchObject({ ClassificationOne: [id] });
        else expect(body).not.toHaveProperty('ClassificationOne');
        return { Code: 200, Count: 1, Data: [job] };
      });
      expect(await jobs(key, { ...ctx, categoryIds: [direction || '研发类'] })).toEqual([
        `${type} ${root}/${channel}/detail?jobAdId=${job.Id}`,
      ]);
    }
  });
});
