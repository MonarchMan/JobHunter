import { assertExamples } from '../../../../scripts/test/examples.js';
import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import type { DiscoveryEvent, SourcePageCollection } from '@jobhunter/recruitment/source-contracts';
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
  probe?: { slug: string; urls: string[] },
): Promise<{
  complete: Extract<DiscoveryEvent, { type: 'complete' }>;
  jobs: Extract<DiscoveryEvent, { type: 'job' }>[];
}> {
  const adapter = createFeishuChannelAdapter({
    company: { slug: probe?.slug ?? 'nio', name: '测试企业' },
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
  it.each([
    ['xpeng', 'category'],
    ['momenta', 'category'],
    ['nio', 'functionCategory'],
    ['ecoflow', 'functionCategory'],
    ['dewu', 'functionCategory'],
    ['unknown', null],
  ] as const)('preserves project and limit without city restrictions for %s', async (slug, key) => {
    const urls: string[] = [];
    await discover('intern', collection(), false, { slug, urls });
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
