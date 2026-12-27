import { assertExamples } from '../../../../scripts/test/examples.js';
import { describe, expect, it } from 'vitest';
import type {
  SourceHealth,
  SourcePageCollectionPage,
  SourcePageCollectionRequest,
  DiscoveryEvent,
  SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';
import { companySourceMember as papegames } from '../../src/sources/companies/papegames/catalog.js';
import { offlineSources, createContext, readDiscovery, samplePage } from './offline-http.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { createFeishuChannelAdapter } from '../../src/sources/shared/feishu/adapter.js';
import { autoFixtures } from '../fixtures/smart-auto.js';

const types = {
  intern: { id: '202', name: '实习', parent: { id: '2', name: '校招' } },
  campus: { id: '201', name: '正式', parent: { id: '2', name: '校招' } },
  social: { id: '101', name: '正式', parent: { id: '1', name: '社招' } },
} as const;

const base = createContext('nio.intern', {});
/** 合成两页混合门户：完整校招与空正文实习；总数保持原始门户口径。 */
function collection(): { -readonly [K in keyof SourcePageCollection]: SourcePageCollection[K] } {
  return {
    coverage: 'complete',
    pages: [
      { ...autoFixtures.feishu, recruit_type: types.campus },
      { ...autoFixtures.feishu, id: '90002', description: '', requirement: '' },
    ].map((row, index) => ({
      page: index + 1,
      url: autoFixtures.feishu.detailUrl,
      total: 2,
      capturedAt: 0,
      records: [row],
    })),
  };
}

/** 直接运行生产渠道视图；禁止任何真实网络访问，保留完成事件供覆盖断言。 */
async function discover(
  channel: keyof typeof types,
  data: SourcePageCollection,
  fail = false,
  probe?: { slug: string; urls: string[]; direction?: 'category' | 'functionCategory' },
): Promise<{
  complete: Extract<DiscoveryEvent, { type: 'complete' }>;
  jobs: Awaited<ReturnType<typeof readDiscovery>>['jobs'];
  adapter: ReturnType<typeof createFeishuChannelAdapter>;
}> {
  const adapter = createFeishuChannelAdapter({
    company: { slug: probe?.slug ?? 'nio', name: '测试企业' },
    ...(probe?.direction ? { direction: probe.direction } : {}),
    channel,
    entryUrl: 'https://nio.jobs.feishu.cn/campus/position/list?project=123&limit=100',
  });

  const result = await readDiscovery(adapter, {
    ...base(),
    ...(probe ? { categoryIds: ['1234', '5678'] } : {}),
    config: adapter.configSchema.parse({}),
    page: {
      snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
      collect: (request) => {
        probe?.urls.push(request.url);
        return fail ? Promise.reject(new Error('portal failed')) : Promise.resolve(data);
      },
    },
  });
  return { adapter, ...result };
}

describe('Feishu logical channel coverage (AUTO-011)', () => {
  const runtime = createFirstPartySourceComposition();
  const offline = offlineSources(runtime);
  /** 使用真实企业注册的适配器，回放单页混合职位并提取分流后的官方 ID。 */
  async function read(key: string, rows: Record<string, unknown>[]): Promise<string[]> {
    const { metadata } = runtime.registry.resolve(key, {});
    const url = metadata.canonicalEntryUrl;
    const records = rows.map((row, index) => ({
      ...autoFixtures.feishu,
      id: String(index + 1),
      detailUrl: url.replace(/list$/u, String(index + 1) + '/detail'),
      ...row,
    }));

    const { jobs } = await offline.discover(key, {
      ...offline.context(key),
      page: samplePage(() => records),
    });
    return jobs.map((job) => job.externalJobId);
  }
  it('水滴社招门户的实习性质优先于社招父类，磐松只在性质缺失时按项目分流', async () => {
    const social = [
      { recruit_type: { ...types.social, id: '301', name: '实习' } },
      { recruit_type: types.social, title: '带教实习生的全职岗位' },
    ];
    await expect(read('waterdrop.intern', social)).resolves.toEqual(['1']);
    await expect(read('waterdrop.social', social)).resolves.toEqual(['2']);
    const campus = ['日常实习', '暑期实习', '校园招聘'].map((name) => ({
      recruit_type: null,
      job_subject: { name: { zh_cn: name } },
    }));
    await expect(read('pine.intern', campus)).resolves.toEqual(['1', '2']);
    await expect(read('pine.campus', campus)).resolves.toEqual(['3']);
    await expect(
      read('pine.campus', [{ ...campus[0], recruit_type: types.campus }]),
    ).resolves.toEqual(['1']);
    await expect(read('pine.campus', [{ recruit_type: null }])).rejects.toMatchObject({
      category: 'parse_changed',
    });
    await expect(read('pine.social', campus)).rejects.toMatchObject({ category: 'parse_changed' });
  });

  it('明汯仅将有明确届次尾标的社招全职分给校招，实习性质优先且其他门户不变', async () => {
    const full = { ...types.social, name: '全职' };
    const rows = [
      { recruit_type: full, title: '量化研究员（2027校招）' },
      { recruit_type: full, title: '量化开发(2028校招)' },
      { recruit_type: full, title: '2027校招负责人' },
      { recruit_type: full, title: '量化开发' },
      { recruit_type: { ...full, id: '301', name: '实习' }, title: '量化开发（2027校招）' },
    ];
    await expect(read('mhfunds.intern', rows)).resolves.toEqual(['5']);
    await expect(read('mhfunds.campus', rows)).resolves.toEqual(['1', '2']);
    await expect(read('mhfunds.social', rows)).resolves.toEqual(['3', '4']);
    await expect(read('waterdrop.social', rows)).resolves.toEqual(['1', '2', '3', '4']);
  });

  it('库洛以官方项目区分实习与校招，拒绝未识别项目', async () => {
    const rows = ['日常实习生招聘', '2027届秋季校园招聘'].map((name) => ({
      recruit_type: null,
      job_subject: { name: { zh_cn: name } },
    }));
    await expect(read('kurogame.intern', rows)).resolves.toEqual(['1']);
    await expect(read('kurogame.campus', rows)).resolves.toEqual(['2']);
    await expect(
      read('kurogame.campus', [
        { recruit_type: null, job_subject: { name: { zh_cn: '新设项目' } } },
      ]),
    ).rejects.toThrow(/project/);
  });
  it('叠纸日常实习和寒假实习分别从社招与校招入口读取，两个分区都需覆盖', () => {
    const sources = papegames.catalog.find((row) => row.channel.type === 'intern')?.sources;
    expect(sources).toMatchObject([
      {
        adapterKey: 'papegames.intern',
        baseUrl: 'https://career.papegames.com/campus/position/list',
        coverageRole: 'required',
      },
      {
        adapterKey: 'papegames.intern.social',
        baseUrl: 'https://career.papegames.com/social/position/list',
        coverageRole: 'required',
      },
    ]);
  });

  it.each([
    ['sample', 'category'],
    ['sample', 'functionCategory'],
    ['xpeng', null],
    ['sample', null],
  ] as const)('仅按声明下推 %s 的 %s，保留项目与页长且不限城市', async (slug, key) => {
    const urls: string[] = [];
    await discover('intern', collection(), false, {
      slug,
      urls,
      ...(key ? { direction: key } : {}),
    });
    expect(urls).toHaveLength(1);
    expect(Object.fromEntries(new URL(urls[0] ?? '').searchParams)).toEqual({
      project: '123',
      limit: '100',
      ...(key ? { [key]: '1234,5678' } : {}),
    });
  });

  it('正文损坏时按官方招聘类型分流，不受标题中的其他渠道关键词影响', async () => {
    const data = collection();
    data.pages = data.pages.map((page) => ({
      ...page,
      records: page.records.map((row) => ({ ...row, title: '社招', description: 123 })),
    }));
    for (const channel of ['intern', 'campus'] as const) {
      const result = await discover(channel, data);
      expect(result.jobs).toHaveLength(1);
      expect(result.jobs[0]?.skip).toBeUndefined();
      expect(result.complete.coverage).toBe('complete');
    }
    expect((await discover('social', data)).jobs).toEqual([]);
  });
  it('tracks missing bodies without downgrading either channel or rewriting totals', async () => {
    const data = collection();
    const original = structuredClone(data);

    for (const channel of ['campus', 'intern'] as const) {
      const { jobs, complete } = await discover(channel, data);
      expect(complete).toMatchObject({
        coverage: 'complete',
        pages: 2,
        discoveredCount: 1,
        diagnostics: { reason: null, absenceReliable: true },
      });
      if (channel === 'intern')
        expect(jobs).toMatchObject([
          {
            externalJobId: '90002',
            skip: { reason: 'missing_official_body', recruitmentCategory: 'internship' },
          },
        ]);
    }
    expect(data).toEqual(original);
  });

  assertExamples(['intern', 'campus', 'social'] as const)(
    'attributes missing bodies only to %s',
    async (channel) => {
      const data = collection();
      data.pages = data.pages.map((page) => ({
        ...page,
        records: page.records.map((row) => ({ ...row, recruit_type: types[channel] })),
      }));
      const result = await discover(channel, data);
      expect(result.complete).toMatchObject({
        coverage: 'complete',
        discoveredCount: 2,
        diagnostics: { reason: null, absenceReliable: true },
      });
      const [valid, skipped] = result.jobs;
      if (!valid || !skipped) throw new Error('缺少飞书混合正文样本');
      expect(skipped.skip?.reason).toBe('missing_official_body');
      const ctx = { ...base(), config: result.adapter.configSchema.parse({}) };
      const { job } = await result.adapter.normalize({ discovered: valid, detail: null }, ctx);
      expect(job.locations).toEqual(['合成城市']);
      expect(job.description).toContain('掌握合成训练流程');
      await expect(
        result.adapter.normalize({ discovered: skipped, detail: null }, ctx),
      ).rejects.toThrow();
      const other = channel === 'campus' ? 'intern' : 'campus';
      expect((await discover(other, data)).complete).toMatchObject({
        coverage: 'complete',
        discoveredCount: 0,
        diagnostics: { absenceReliable: true },
      });
    },
  );

  it('preserves upstream interruption and retry diagnostics even with a target missing body', async () => {
    const data = collection();
    data.coverage = 'partial';
    data.diagnostics = { reason: 'maximum_pages_reached', retryable: true };
    for (const channel of ['intern', 'campus'] as const)
      expect((await discover(channel, data)).complete).toMatchObject({
        coverage: 'partial',
        diagnostics: { reason: 'maximum_pages_reached', retryable: true, absenceReliable: false },
      });
  });

  assertExamples(['unknown', 'missing'] as const)(
    'rejects %s category even when the body is empty',
    async (mode) => {
      const data = collection();
      data.pages = data.pages.map((page) => ({
        ...page,
        records: page.records.map((row) => ({
          ...row,
          description: '',
          requirement: '',
          recruit_type: mode === 'unknown' ? { id: '999', name: '未知' } : null,
        })),
      }));
      await expect(discover('campus', data)).rejects.toThrow('category is unknown');
    },
  );

  assertExamples(['changed-total', 'count-mismatch', 'duplicate-empty', 'unreliable'] as const)(
    'preserves original portal reliability for %s',
    async (mode) => {
      const data = collection();
      if (mode === 'unreliable')
        data.diagnostics = { reason: null, retryable: false, absenceReliable: false };
      data.pages = data.pages.map((page) => ({
        ...page,
        total:
          mode === 'count-mismatch' || (mode === 'changed-total' && page.page === 2)
            ? 3
            : page.total,
        records:
          mode === 'duplicate-empty'
            ? [{ ...autoFixtures.feishu, description: '', requirement: '' }]
            : page.records,
      }));
      const { complete } = await discover('campus', data);
      expect(complete.diagnostics?.absenceReliable).toBe(false);
      expect(complete.coverage).toBe('complete');
      if (mode === 'changed-total') expect(complete.diagnostics?.totalChanged).toBe(true);
    },
  );

  it('propagates request failures instead of producing a complete empty channel', async () => {
    await expect(discover('campus', collection(), true)).rejects.toThrow('portal failed');
  });
});

const entryUrl = 'https://example.jobs.feishu.cn/intern/position/list';
const redirected = 'https://example.jobs.feishu.cn/social/position/list';

/** 即使浏览器按请求入口生成了看似正确的详情链接，也须核对列表实际落地页。 */
function page(url: string, number = 1): SourcePageCollectionPage {
  return {
    url,
    page: number,
    capturedAt: 0,
    total: 1,
    records: [
      {
        id: String(number),
        title: '软件开发',
        recruit_type: null,
        job_subject: { name: { zh_cn: '暑期实习' } },
        description: '负责客户端开发',
        detailUrl: `https://example.jobs.feishu.cn/intern/position/${String(number)}/detail`,
      },
    ],
  };
}

/** 同一组样本用于流式发现和探针，探针按约定直接返回页面。 */
function fixture(
  mode: 'portal' | 'subject',
  pages: SourcePageCollectionPage[],
): {
  events: DiscoveryEvent[];
  health: () => Promise<SourceHealth>;
  discover: () => Promise<void>;
} {
  const adapter = createFeishuChannelAdapter({
    company: { slug: 'example', name: '合成企业' },
    channel: 'intern',
    entryUrl,
    ...(mode === 'portal'
      ? { portalCategory: 'internship' as const }
      : { subjects: new Map([['暑期实习', 'internship']] as const) }),
  });
  const context = {
    ...base(),
    config: adapter.configSchema.parse({}),
    page: {
      snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
      async collect(request: SourcePageCollectionRequest) {
        if (request.onPage) for (const current of pages) await request.onPage(current);
        return { coverage: 'complete' as const, pages: request.onPage ? [] : pages };
      },
    },
  };
  const events: DiscoveryEvent[] = [];
  return {
    events,
    health: () => adapter.healthCheck(context),
    async discover() {
      for await (const event of adapter.discover(context)) events.push(event);
    },
  };
}

describe('飞书招聘门户归属', () => {
  it.each(['portal', 'subject'] as const)('同域跨分区中止 %s 分流且探针不报健康', async (mode) => {
    const run = fixture(mode, [page(redirected)]);
    await expect(run.discover()).rejects.toMatchObject({ category: 'parse_changed' });
    expect(run.events).toEqual([]);
    await expect(run.health()).resolves.toMatchObject({
      status: 'unhealthy',
      errorCategory: 'parse_changed',
    });
  });

  it('第二页跳转到其他分区的空列表不能作为完整覆盖', async () => {
    const run = fixture('portal', [page(entryUrl), { ...page(redirected, 2), records: [] }]);
    await expect(run.discover()).rejects.toMatchObject({ category: 'parse_changed' });
    expect(run.events.map((event) => event.type)).toEqual(['job', 'page']);
  });

  it('没有页面证据时不能把缺失响应当作空列表', async () => {
    await expect(fixture('portal', []).discover()).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });

  it('保留原分区时允许列表追加筛选、页码和末尾斜杠', async () => {
    const run = fixture('subject', [page(entryUrl + '/?category=123&page=1')]);
    await run.discover();
    expect(run.events[0]).toMatchObject({ type: 'job', category: 'internship' });
    expect(run.events.at(-1)).toMatchObject({ type: 'complete', coverage: 'complete' });
    await expect(run.health()).resolves.toMatchObject({ status: 'healthy' });
  });
});
