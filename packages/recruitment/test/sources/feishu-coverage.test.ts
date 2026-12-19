import { assertExamples } from '../../../../scripts/test/examples.js';
import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import {
  AdapterRegistry,
  type DiscoveryEvent,
  type SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';
import { createProtocolRuntime } from '../../src/sources/catalog/protocol-runtime.js';
import { companySourceMember as pine } from '../../src/sources/companies/pine/catalog.js';
import { companySourceMember as waterdrop } from '../../src/sources/companies/waterdrop/catalog.js';
import { createFeishuChannelAdapter } from '../../src/sources/shared/feishu/adapter.js';
import { autoFixtures } from '../fixtures/smart-auto.js';

const types = {
  intern: { id: '202', name: '实习', parent: { id: '2', name: '校招' } },
  campus: { id: '201', name: '正式', parent: { id: '2', name: '校招' } },
  social: { id: '101', name: '正式', parent: { id: '1', name: '社招' } },
} as const;

/** 合成两页混合门户：完整校招与空正文实习；总数保持原始门户口径。 */
function collection(): { -readonly [K in keyof SourcePageCollection]: SourcePageCollection[K] } {
  return {
    coverage: 'complete',
    pages: [
      {
        page: 1,
        url: autoFixtures.feishu.detailUrl,
        total: 2,
        capturedAt: 0,
        records: [{ ...autoFixtures.feishu, recruit_type: types.campus }],
      },
      {
        page: 2,
        url: autoFixtures.feishu.detailUrl,
        total: 2,
        capturedAt: 0,
        records: [{ ...autoFixtures.feishu, id: '90002', description: '', requirement: '' }],
      },
    ],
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
  jobs: Extract<DiscoveryEvent, { type: 'job' }>[];
}> {
  const adapter = createFeishuChannelAdapter({
    company: { slug: probe?.slug ?? 'nio', name: '测试企业' },
    ...(probe?.direction ? { direction: probe.direction } : {}),
    channel,
    entryUrl: 'https://nio.jobs.feishu.cn/campus/position/list?project=123&limit=100',
  });
  const events: DiscoveryEvent[] = [];
  for await (const event of adapter.discover({
    companyId: parseId('018f0000-0000-7000-8000-000000000121', 'Company'),
    sourceId: parseId('018f0000-0000-7000-8000-000000000300', 'JobSource'),
    requestId: 'coverage-test',
    cursor: null,
    ...(probe ? { categoryIds: ['1234', '5678'] } : {}),
    signal: new AbortController().signal,
    timeoutMs: 1000,
    config: adapter.configSchema.parse({}),
    http: { request: () => Promise.reject(new Error('Unexpected HTTP')) },
    page: {
      snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
      collect: (request) => {
        probe?.urls.push(request.url);
        return fail ? Promise.reject(new Error('portal failed')) : Promise.resolve(data);
      },
    },
  }))
    events.push(event);
  const complete = events.find((event) => event.type === 'complete');
  if (!complete) throw new Error('Missing completion');
  return { complete, jobs: events.filter((event) => event.type === 'job') };
}

describe('Feishu logical channel coverage (AUTO-011)', () => {
  it('水滴社招门户的实习性质优先于社招父类，磐松只在性质缺失时按项目分流', async () => {
    const registry = new AdapterRegistry();
    for (const member of [pine, waterdrop])
      for (const register of Object.values(createProtocolRuntime(member).adapters))
        register(registry);
    /** 使用真实企业注册的适配器，回放单页混合职位并提取分流后的官方 ID。 */
    async function read(key: string, rows: Record<string, unknown>[]): Promise<string[]> {
      const { adapter, config, metadata } = registry.resolve(key, {});
      const url = metadata.canonicalEntryUrl;
      const records = rows.map((row, index) => ({
        ...autoFixtures.feishu,
        id: String(index + 1),
        detailUrl: url.replace(/list$/u, String(index + 1) + '/detail'),
        ...row,
      }));
      const results: string[] = [];
      for await (const event of adapter.discover({
        companyId: parseId('018f0000-0000-7000-8000-000000000601', 'Company'),
        sourceId: parseId('018f0000-0000-7000-8000-000000002201', 'JobSource'),
        requestId: 'finance-coverage',
        config,
        cursor: null,
        signal: new AbortController().signal,
        timeoutMs: 1000,
        http: { request: () => Promise.reject(new Error('Unexpected HTTP')) },
        page: {
          snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
          collect: () =>
            Promise.resolve({
              coverage: 'complete',
              pages: [{ page: 1, url, records, total: records.length, capturedAt: 0 }],
            }),
        },
      })) {
        if (event.type === 'job') results.push(event.job.externalJobId);
      }
      return results;
    }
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
      expect(result.jobs[0]?.job.skip).toBeUndefined();
      expect(result.complete.coverage).toBe('complete');
    }
    expect((await discover('social', data)).jobs).toEqual([]);
  });
  it('tracks missing bodies without downgrading either channel or rewriting totals', async () => {
    const data = collection();
    const original = structuredClone(data);
    expect((await discover('campus', data)).complete).toMatchObject({
      coverage: 'complete',
      pages: 2,
      discoveredCount: 1,
      diagnostics: { reason: null, absenceReliable: true },
    });
    const intern = await discover('intern', data);
    expect(intern.complete).toMatchObject({
      coverage: 'complete',
      discoveredCount: 1,
      diagnostics: { reason: null, absenceReliable: true },
    });
    expect(intern.jobs).toMatchObject([
      {
        job: {
          externalJobId: '90002',
          skip: { reason: 'missing_official_body', recruitmentCategory: 'internship' },
        },
      },
    ]);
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
      expect(result.jobs.filter(({ job }) => job.skip)).toHaveLength(1);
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
