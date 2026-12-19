import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import type {
  DiscoverContext,
  DiscoveryEvent,
  SourcePageClient,
} from '@jobhunter/recruitment/source-contracts';
import { deepseekEmployment } from '../../src/sources/companies/deepseek/runtime.js';
import { createMokaCardAdapter } from '../../src/sources/shared/moka/cards.js';
import type { InlineJobFields } from '../../src/sources/shared/paged-json/adapter.js';
import { artificialIntelligenceIndustryPackage } from '../../src/sources/catalog/industries/artificial-intelligence.js';

const url = 'https://app.mokahr.com/campus-recruitment/example/100/';
const company = { slug: 'example', name: '合成企业' };
const first = 'a3db21be-d85f-4fa1-b850-05a8accb16cd';
const second = '1a145e65-5bcd-49b4-8c9e-25bcfe96305c';

/** 合成公开卡片的原始列表记录，标题故意包含干扰词。 */
function card(
  id: string,
  headers: string[],
  description: string | null = '研发平台与工具',
): { id: string; expandedCard: Parameters<typeof deepseekEmployment>[0] } {
  return {
    id,
    expandedCard: {
      headers,
      title: '社招团队实习项目负责人',
      url: url + '#/job/' + id,
      description,
    },
  };
}

/** 走生产分流、列表发现与详情获取路径，记录回查独立详情的次数。 */
async function discover(
  channel: 'intern' | 'campus',
  records: ReturnType<typeof card>[],
  redirect?: string,
): Promise<{
  details: InlineJobFields[];
  detailReads: string[];
  complete: DiscoveryEvent | undefined;
}> {
  const adapter = createMokaCardAdapter(company, channel, {
    adapterKey: 'example.' + channel,
    baseUrl: url + '#/jobs',
    recruitmentType: 'campus',
  });
  const detailReads: string[] = [];
  const collect: NonNullable<SourcePageClient['collect']> = (request) => {
    const detail = request.url.includes('#/job/');
    if (detail) detailReads.push(request.url);
    else expect(request.mokaExpandedCards).toBe('headers');
    return Promise.resolve({
      coverage: 'complete',
      pages: [
        {
          page: 1,
          url: redirect ?? request.url,
          capturedAt: 0,
          total: records.length,
          hasNext: false,
          records: detail
            ? [
                {
                  id: first,
                  title: '社招团队实习项目负责人',
                  description: '官网详情正文',
                  metadata: { 职位性质: '实习', 工作地点: '南京市' },
                  headerFields: [],
                  headerLocations: [],
                },
              ]
            : records,
        },
      ],
    });
  };
  const context: DiscoverContext<{ maximumPages: number }> = {
    sourceId: parseId('018f0000-0000-7000-8000-000000001032', 'JobSource'),
    companyId: parseId('018f0000-0000-7000-8000-000000000310', 'Company'),
    requestId: 'fixture',
    config: { maximumPages: 1 },
    timeoutMs: 30000,
    signal: new AbortController().signal,
    cursor: null,
    http: { request: () => Promise.reject(Error('Unexpected request')) },
    page: { collect, snapshot: () => Promise.reject(Error('Unexpected snapshot')) },
  };
  const events: DiscoveryEvent[] = [];
  for await (const event of adapter.discover(context)) events.push(event);
  const jobs = events.filter((event) => event.type === 'job');
  const readDetail = adapter.fetchDetail;
  if (!readDetail) throw Error('Missing Moka detail reader');
  const details = await Promise.all(jobs.map(({ job }) => readDetail(job, context)));
  return { details, detailReads, complete: events.at(-1) };
}

describe('人工智能行业企业与公开招聘分区', () => {
  it('双入口实习分别保存校园与社招详情地址和来源身份', () => {
    const entries = artificialIntelligenceIndustryPackage.companies.flatMap(({ catalog }) =>
      catalog.filter(({ channel }) => channel.type === 'intern'),
    );
    const dual = entries.filter(({ sources }) => sources.length === 2);
    expect(dual.map(({ company }) => company.slug).sort()).toEqual([
      'dptechnology',
      'minimax',
      'moonshot',
      'stepfun',
      'zhipu',
    ]);
    for (const { company, sources } of dual) {
      expect(sources.map((source) => source.adapterKey)).toEqual([
        company.slug + '.intern',
        company.slug + '.intern.social',
      ]);
      expect(new Set(sources.map((source) => source.baseUrl)).size).toBe(2);
    }
  });

  it('实习和正式共用列表，按官网性质分流，标题、职能和部门不作为地点', async () => {
    const rows = [
      card(first, ['算法中心', '实习', '算法类', '广东·深圳市 北京市']),
      card(second, ['其它', '算法研究']),
    ];
    const internship = await discover('intern', rows);
    const campus = await discover('campus', rows);
    expect(internship.details).toMatchObject([
      {
        externalJobId: first,
        locations: ['广东·深圳市', '北京市'],
        recruitmentCategory: 'internship',
      },
    ]);
    expect(campus.details).toMatchObject([
      {
        externalJobId: second,
        locations: [],
        recruitmentCategory: 'campus',
        employmentType: '其它',
      },
    ]);
    for (const result of [internship, campus]) {
      expect(result.detailReads).toEqual([]);
      expect(result.complete).toMatchObject({
        coverage: 'complete',
        discoveredCount: 1,
        diagnostics: { expectedCount: 2, absenceReliable: true },
      });
    }
  });

  it('跨租户的空列表和非目标渠道卡片都不能确认覆盖', async () => {
    const foreign = url.replace('/example/100/', '/another/200/');
    await expect(
      discover('intern', [], foreign + '#/jobs?page=1&pageSize=30'),
    ).rejects.toMatchObject({
      category: 'parse_changed',
    });
    const row = card(first, ['全职', '南京市']);
    row.expandedCard.url = foreign + '#/job/' + first;
    await expect(discover('intern', [row])).rejects.toMatchObject({ category: 'parse_changed' });
  });

  it.each([
    [['实习', '陕西'], '工作地点：上海', ['陕西']],
    [['实习', '中国'], '研发北京业务系统', ['中国']],
    [['实习', '北京业务部'], '参与北京总部出差', []],
    [['实习'], '工作地点：北京 / 上海（北京优先）', ['北京', '上海']],
    [['实习'], '工作地：福建省厦门市翔安区', ['福建省厦门市翔安区']],
    [['实习'], '【工作地点】\n\n北京（长期实习优先）', ['北京']],
    [['实习'], '实习地点：深圳 · 新加坡', ['深圳', '新加坡']],
    [['实习'], '任职地点：\n\n杭州市滨江区', ['杭州市滨江区']],
    [['实习'], '任职地点: 南京市', ['南京市']],
    [['实习'], '【任职地点】上海', ['上海']],
    [['实习'], '任职地点：\n岗位职责：\n南京市', []],
    [['实习'], '任职地点：北京业务部', []],
    [['实习'], '意向任职地点：杭州市', []],
  ] as const)('按明确的字段解析工作地点 %s %s', async (headers, body, locations) => {
    const result = await discover('intern', [card(first, [...headers], body)]);
    expect(result.details[0]?.locations).toEqual(locations);
    expect(result.detailReads).toEqual([]);
  });

  it('多地折叠时回查官网详情，优先使用明确的工作地点', async () => {
    const result = await discover('intern', [card(first, ['实习', '上海市等4个地点'])]);
    expect(result.details[0]?.locations).toEqual(['南京市']);
    expect(result.detailReads).toHaveLength(1);
  });

  it('职位性质缺失时中止，禁止将协议漂移视为有效空列表', async () => {
    await expect(discover('intern', [card(first, ['研发', '南京市'])])).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });

  it.each([null, '新增', '11'])('展开正文为 %s 回查详情，拒绝链接与 UUID 不符', async (body) => {
    const row = card(first, ['实习'], body);
    const result = await discover('intern', [row]);
    expect(result.details).toMatchObject([{ description: '官网详情正文', locations: ['南京市'] }]);
    expect(result.detailReads).toEqual([url + '#/job/' + first]);
    row.expandedCard.url = url + '#/job/' + second;
    await expect(discover('intern', [row])).rejects.toMatchObject({ category: 'parse_changed' });
  });

  it.each([
    ['【岗位类别】：实习（可转正）', '实习'],
    ['招聘方向【全职/实习】：数据', '兼收'],
    ['【岗位类别】实习/全职', '兼收'],
    ['指导实习生开发训练工具', '正式'],
  ])('深度求索仅识别正文的明确招聘栏目 %s', (description, expected) => {
    expect(deepseekEmployment(card(first, [], description).expandedCard)).toBe(expected);
  });
});
