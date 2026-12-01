import { assertExamples } from '../../../../scripts/test/examples.js';
import { readFile } from 'node:fs/promises';
import { parseId } from '@jobhunter/common/domain';
import {
  collectDiscovery,
  defineSourceContractSuite,
  type DiscoverContext,
  type SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  bilibiliDescriptionText,
  bilibiliCampusProtocol,
  bilibiliCampusConfigSchema,
  createBilibiliInternAdapter,
  type BilibiliCampusConfig,
} from '../../src/sources/index.js';

const {
  parseJob: parseBilibiliSocialJob,
  parsePage: parseBilibiliSocialPage,
  parseRequest: parseBilibiliSocialRequest,
} = bilibiliCampusProtocol('intern');
const fixtureText = await readFile(
  new URL('./fixtures/bilibili/intern/job.json', import.meta.url),
  'utf8',
);
const job = parseBilibiliSocialJob(JSON.parse(fixtureText) as unknown);
const config = bilibiliCampusConfigSchema.parse({ pageSize: 1 });

/** 合成职位样本加一个独立合成 ID，只用于模拟分页异常，不作在线证据。 */
function collection(): SourcePageCollection {
  return {
    coverage: 'complete',
    pages: [
      {
        page: 1,
        url: 'https://jobs.bilibili.com/campus/positions',
        records: [job],
        total: 2,
        capturedAt: 0,
      },
      {
        page: 2,
        url: 'https://jobs.bilibili.com/campus/positions',
        records: [{ ...job, id: '900000001' }],
        total: 2,
        capturedAt: 0,
      },
    ],
  };
}

/** 注入固定采样客户端，任何 HTTP 或页面导航都会使离线测试失败。 */
function context(
  value: SourcePageCollection = collection(),
): DiscoverContext<BilibiliCampusConfig> {
  return {
    companyId: parseId('018f0000-0000-7000-8000-000000000117', 'Company'),
    sourceId: parseId('018f0000-0000-7000-8000-000000000249', 'JobSource'),
    requestId: 'bilibili-fixture',
    config,
    cursor: null,
    signal: new AbortController().signal,
    timeoutMs: 1000,
    http: { request: () => Promise.reject(new Error('Offline test must not use HTTP.')) },
    page: {
      snapshot: () => Promise.reject(new Error('Offline test must not navigate.')),
      collect: vi.fn().mockResolvedValue(value),
    },
  };
}

describe('Bilibili intern contract (SWT-020, SWT-021)', () => {
  it('passes the shared adapter contract and normalizes official fields', async () => {
    const adapter = createBilibiliInternAdapter();
    const ctx = context();
    for (const test of defineSourceContractSuite(createBilibiliInternAdapter, {
      context: ctx,
      expectedExternalJobIds: [job.id, '900000001'],
      expectedCoverage: 'complete',
      normalizationCases: [
        {
          discovered: {
            externalJobId: job.id,
            sourceUrl: `https://jobs.bilibili.com/campus/positions/${job.id}`,
            raw: job,
          },
          detail: null,
        },
      ],
      fixtureText,
    }))
      await test.run();
    const normalized = await adapter.normalize(
      {
        discovered: {
          externalJobId: job.id,
          sourceUrl: `https://jobs.bilibili.com/campus/positions/${job.id}`,
          raw: job,
        },
        detail: null,
      },
      ctx,
    );
    expect(normalized.job).toMatchObject({
      externalJobId: '900000010',
      recruitmentCategory: 'internship',
      locations: ['上海'],
      employmentType: '实习',
      publishedAt: Date.parse('2026-09-09T13:21:06Z'),
    });
    expect(normalized.job.description).toContain('工作要求');
    expect(normalized.job.detailUrl).toBe('https://jobs.bilibili.com/campus/positions/900000010');
    expect(ctx.page?.collect).toHaveBeenCalledWith(
      expect.objectContaining({
        pageSize: 1,
        minimumRequestIntervalMs: 5000,
        responseShape: 'bilibili-intern',
      }),
    );
  });

  assertExamples(['duplicate', 'short', 'missing', 'total', 'page'] as const)(
    'validates the actual boundary of a %s collection',
    async (kind) => {
      const original = collection();
      const first = original.pages[0];
      const last = original.pages[1];
      if (!first || !last) throw new Error('Missing fixture page.');
      const pages =
        kind === 'missing'
          ? [last]
          : [
              first,
              {
                ...last,
                ...(kind === 'duplicate' ? { records: first.records } : {}),
                ...(kind === 'short' ? { records: [] } : {}),
                ...(kind === 'total' ? { total: 3 } : {}),
                ...(kind === 'page' ? { page: 1 } : {}),
              },
            ];
      const result = await collectDiscovery(
        createBilibiliInternAdapter().discover(context({ ...original, pages })),
      );
      expect(result.completion.coverage).toBe(
        kind === 'missing' || kind === 'page' ? 'partial' : 'complete',
      );
      expect(result.completion.diagnostics?.absenceReliable).toBe(false);
    },
  );

  it('preserves sampled coverage and permits a verified zero result', async () => {
    const adapter = createBilibiliInternAdapter();
    const sampled = await collectDiscovery(
      adapter.discover(
        context({
          ...collection(),
          coverage: 'partial',
          diagnostics: { reason: 'sampled_pages', retryable: false },
        }),
      ),
    );
    expect(sampled.completion).toMatchObject({
      coverage: 'partial',
      diagnostics: { reason: 'sampled_pages' },
    });
    const empty = await collectDiscovery(
      adapter.discover(
        context({
          coverage: 'complete',
          pages: [],
          diagnostics: { expectedCount: 0, reason: null, retryable: false },
        }),
      ),
    );
    expect(empty.completion).toMatchObject({ coverage: 'complete', discoveredCount: 0 });
    await expect(
      collectDiscovery(adapter.discover(context({ coverage: 'complete', pages: [] }))),
    ).rejects.toMatchObject({ category: 'parse_changed' });
  });

  it('accepts internships from both recruitment systems and normalizes the mixed collection', async () => {
    const mixed = parseBilibiliSocialPage({
      code: 0,
      data: { total: 2, list: [job, { ...job, id: '900000011', recruitType: 1 }] },
    });
    expect(mixed.records.map((record) => record.recruitType)).toEqual([0, 1]);
    const ctx = context({
      coverage: 'complete',
      pages: mixed.records.map((record, index) => ({
        page: index + 1,
        url: 'https://jobs.bilibili.com/campus/positions?type=0',
        records: [record],
        total: mixed.total,
        capturedAt: 0,
      })),
    });
    const adapter = createBilibiliInternAdapter();
    let count = 0;
    for await (const event of adapter.discover(ctx)) {
      if (event.type === 'complete') expect(event.coverage).toBe('complete');
      if (event.type !== 'job') continue;
      const normalized = await adapter.normalize({ discovered: event.job, detail: null }, ctx);
      expect(normalized.job.recruitmentCategory).toBe('internship');
      expect(normalized.job.employmentType).toBe('实习');
      count += 1;
    }
    expect(count).toBe(2);
  });

  it('rejects full-time and unknown recruitment types, changed fields and unavailable sessions', async () => {
    expect(() => parseBilibiliSocialJob({ ...job, recruitType: 2 })).toThrow();
    expect(() => parseBilibiliSocialJob({ ...job, recruitType: null })).toThrow();
    for (const recruitType of [0, 1]) {
      expect(() =>
        parseBilibiliSocialPage({
          code: 0,
          data: { total: 1, list: [{ ...job, recruitType, positionTypeName: '全职' }] },
        }),
      ).toThrow('schema changed');
    }
    expect(() => parseBilibiliSocialJob({ ...job, positionDescription: '' })).toThrow();
    expect(() =>
      parseBilibiliSocialPage({ code: -101, data: null, message: 'private session' }),
    ).toThrow('anonymous session');
    expect(() => parseBilibiliSocialPage({ code: 1, data: { total: 0, list: [] } })).toThrow(
      'schema changed',
    );
    expect(() => parseBilibiliSocialPage('<html>verification</html>')).toThrow('schema changed');
    expect(parseBilibiliSocialPage({ code: 0, data: { total: 0, list: [job] } })).toMatchObject({
      total: 0,
      records: [{ id: job.id }],
    });
    const { page: _page, ...withoutBrowser } = context();
    expect(_page).toBeDefined();
    await expect(async () =>
      collectDiscovery(createBilibiliInternAdapter().discover(withoutBrowser)),
    ).rejects.toMatchObject({ category: 'access_blocked' });
    expect((await createBilibiliInternAdapter().healthCheck(withoutBrowser)).errorCategory).toBe(
      'access_blocked',
    );
  });

  it('discards unknown fields and ignores unreliable upstream page counts', () => {
    const result = parseBilibiliSocialPage({
      code: 0,
      data: {
        total: 517,
        pages: 74,
        size: 7,
        list: [{ ...job, unrelatedSecret: 'never persist' }],
      },
    });
    expect(result.total).toBe(517);
    expect(result.records[0]).not.toHaveProperty('unrelatedSecret');
    const body = {
      pageNum: 1,
      pageSize: 50,
      recruitType: null,
      workTypeList: ['0'],
      positionTypeList: ['0'],
      positionName: '',
      postCode: [],
      postCodeList: [],
      workLocationList: [],
      deptCodeList: [],
      practiceTypes: [],
      onlyHotRecruit: 0,
    };
    expect(parseBilibiliSocialRequest(body)).toEqual({ pageNum: 1, pageSize: 50 });
    expect(() => parseBilibiliSocialRequest({ ...body, onlyHotRecruit: 1 })).toThrow();
    expect(() => parseBilibiliSocialRequest({ ...body, workLocationList: ['上海'] })).toThrow();
    expect(() => parseBilibiliSocialRequest({ ...body, practiceTypes: ['1'] })).toThrow();
    expect(() => parseBilibiliSocialRequest({ ...body, positionTypeList: ['9'] })).toThrow();
    expect(() => bilibiliCampusConfigSchema.parse({ pageSize: 101 })).toThrow();
  });

  it('converts HTML and entities and rejects an overflowing publication date', async () => {
    expect(
      bilibiliDescriptionText(
        '<p>A &amp; B<br/>C</p><script>bad()</script><style>bad</style>&#x4e2d;&#25991;&nbsp;',
      ),
    ).toBe('A & B\nC\n中文');
    const ctx = context();
    await expect(async () =>
      createBilibiliInternAdapter().normalize(
        {
          discovered: {
            externalJobId: job.id,
            sourceUrl: `https://jobs.bilibili.com/campus/positions/${job.id}`,
            raw: { ...job, pushTime: '2026-02-30 01:00:00' },
          },
          detail: null,
        },
        ctx,
      ),
    ).rejects.toMatchObject({ category: 'parse_changed' });
  });

  it('caps health collection to one page', async () => {
    const ctx = context();
    const health = await createBilibiliInternAdapter().healthCheck(ctx);
    expect(health.status).toBe('healthy');
    expect(ctx.page?.collect).toHaveBeenCalledWith(expect.objectContaining({ maximumPages: 1 }));
  });
});
