import { assertExamples } from '../../../../scripts/test/examples.js';
import {
  createContext,
  checkSource,
  readSample,
  sampleClient,
  checkBrowserPages,
} from './offline-http.js';
import {
  collectDiscovery,
  AdapterRegistry,
  type DiscoverContext,
  type SourcePageCollection,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { describe, it, expect, vi } from 'vitest';
import {
  createDidiAdapter,
  didiSites,
  didiConfigSchema,
  parseDidiPage,
  parseDidiDetail,
  parseDidiJob,
  validateDidiCollection,
  didiText,
  didiPageNumbers,
  type DidiKey,
  type DidiConfig,
  type DidiJob,
} from '../../src/sources/index.js';

const fixture = (await readSample('didi/jobs.json')) as {
  socialList: unknown;
  socialDetail: unknown;
  intern: Record<string, unknown>;
  campus: Record<string, unknown>;
};
/** 用合成非空校园记录验证未来精英协议，不替代该站的线上详情门禁。 */
function listed(key: DidiKey): DidiJob {
  const job = parseDidiPage(
    key === 'didi.social'
      ? fixture.socialList
      : {
          jobStats: { orgId: 'didiglobal', total: 1 },
          jobs: [key === 'didi.intern' ? fixture.intern : fixture.campus],
        },
    key,
  ).records[0];
  if (!job) throw new Error('Missing synthetic Didi job.');
  return job;
}
/** 离线客户端不得访问网络；详情独立返回并验证 ID。 */
function context(key: DidiKey, value?: SourcePageCollection): DiscoverContext<DidiConfig> {
  const job = listed(key);
  return {
    ...createContext(key, didiConfigSchema(key).parse({}))(),
    http: sampleClient((request) =>
      request.url.includes('/view/') ? fixture.socialDetail : fixture.socialList,
    ),
    page: {
      snapshot: () => Promise.reject(new Error('No offline navigation.')),
      collect: vi.fn((request: SourcePageCollectionRequest): Promise<SourcePageCollection> => {
        const detail = request.responseShape === 'didi-moka-detail';
        if (!detail && value) return Promise.resolve(value);
        const records = detail ? [{ ...job, description: '合成测试职责\n合成测试要求' }] : [job];
        return Promise.resolve({
          coverage: 'complete',
          pages: [
            {
              page: 1,
              url: detail ? request.url : didiSites[key].entry,
              total: 1,
              capturedAt: 0,
              records,
            },
          ],
        });
      }),
    },
  };
}
describe('Didi contracts and public schemas (SWT-013, SWT-014)', () => {
  it('实习列表缺少部门时仍可按标题和职能预筛，未知归类继续取详情', () => {
    const row = {
      ...listed('didi.intern'),
      title: '平台工程师',
      department: '平台',
      taxonomy: '技术',
    };
    const a = createDidiAdapter('didi.intern');
    expect(a.listFamily?.(row)).toBe('其他');
    expect(a.listFamily?.({ ...row, title: '平台后端工程师' })).toBe('研发');
    expect(a.listFamily?.({ ...row, department: null, title: '后端工程师' })).toBe('研发');
    expect(a.listFamily?.({ ...row, taxonomy: null })).toBeNull();
    expect(createDidiAdapter('didi.social').listFamily?.(row)).toBeNull();
  });

  /** 只改一个官方字段，保留完整的实习分区和列表协议。 */
  function internship(fields: Record<string, unknown>): DidiJob {
    const job = parseDidiPage(
      { jobStats: { orgId: 'didiglobal', total: 1 }, jobs: [{ ...fixture.intern, ...fields }] },
      'didi.intern',
    ).records[0];
    if (!job) throw new Error('缺少滴滴实习样本');
    return job;
  }
  it('实习仅凭有效修改时间延长缓存，保留空地点以便详情补齐', () => {
    const adapter = createDidiAdapter('didi.intern');
    const read = (updatedAt: unknown): DidiJob => internship({ updatedAt });
    const time = '2026-12-23T15:33:45';
    expect(read(time).updatedAt).toBe(time);
    expect(adapter.detailEvidence?.(read(time))).toEqual({ locations: [], hasUpdateTime: true });
    for (const value of [undefined, null, '2026-02-30T00:00:00']) {
      expect(adapter.detailEvidence?.(read(value)).hasUpdateTime).toBe(false);
    }
  });

  it('未知职位状态只报告安全的错误路径，避免携带原始字段值', () => {
    expect(() => internship({ status: 'private-unrecognized-status' })).toThrow(
      'Didi public job schema changed (status:invalid_value).',
    );
  });

  it('accepts current social details without recruitType and excludes paused rows', () => {
    const social = listed('didi.social');
    const current = structuredClone(fixture.socialDetail) as {
      data: { recruitType?: string; jdStatus: number };
    };
    delete current.data.recruitType;
    const parsed = parseDidiDetail(current, 'didi.social', social);
    expect(parsed.status).toBe('open');
    const paused = structuredClone(current);
    paused.data.jdStatus = 3;
    expect(() => parseDidiDetail(paused, 'didi.social', social)).toThrow('Didi job is not open.');
  });
  it.each(['complete', 'partial'] as const)(
    '实习分区 %s 时校验原始页，排除全职及暂停或关闭的职位',
    async (coverage) => {
      const key = 'didi.intern';
      const adapter = createDidiAdapter(key);
      for (const fields of [{ commitment: '全职' }, { status: 'pause' }, { status: 'closed' }]) {
        const job = internship(fields);
        const page = {
          page: 1,
          url: didiSites[key].entry,
          total: 1,
          records: [job],
          capturedAt: 0,
        };
        const ctx = context(key, { coverage, pages: [page] });
        const { completion } = await collectDiscovery(adapter.discover(ctx));
        expect(completion).toMatchObject({
          coverage,
          discoveredCount: 0,
          diagnostics: {
            expectedCount: coverage === 'complete' ? 0 : null,
            ...(fields.status ? {} : { skippedRecruitmentType: 1 }),
          },
        });
        if (fields.status) {
          expect((await adapter.healthCheck(ctx)).status).toBe('degraded');
          const discovered = {
            externalJobId: job.id,
            sourceUrl: didiSites[key].detail + job.id,
            raw: job,
          };
          await expect(async () =>
            adapter.normalize({ discovered, detail: job }, ctx),
          ).rejects.toMatchObject({ category: 'not_found' });
        } else {
          const check = (records: DidiJob[]): ReturnType<typeof validateDidiCollection> =>
            validateDidiCollection({ coverage, pages: [{ ...page, total: 2, records }] }, key, 30);
          expect(check([job]).coverage).toBe(coverage);
          expect(check([job, job]).diagnostics).toMatchObject({
            reason: coverage === 'complete' ? null : 'incomplete_collection',
            duplicateIds: 1,
            absenceReliable: false,
          });
        }
      }
    },
  );
  assertExamples([
    { hireMode: 1, commitment: '未知' },
    { hireMode: 99, commitment: '全职' },
    { hireMode: 2, commitment: '全职' },
  ])('rejects unverified intern recruitment combinations: %j (SWT-014)', (fields) => {
    expect(() => internship(fields)).toThrow('Didi Moka recruitment type changed');
  });
  it('validates actual social page/size echoes and never invents them (SWT-017)', () => {
    const raw = fixture.socialList as { meta: unknown; data: Record<string, unknown> };
    for (const data of [
      { ...raw.data, page: 2 },
      { ...raw.data, page: undefined },
      { ...raw.data, size: 10 },
      { ...raw.data, size: undefined },
    ])
      expect(() => parseDidiPage({ ...raw, data }, 'didi.social', 1)).toThrow();
    expect(
      parseDidiPage({ ...raw, data: { ...raw.data, page: 65 } }, 'didi.social', 65).records,
    ).toHaveLength(1);
  });
  it('requires a fetchDetail implementation for required metadata (SWT-016)', () => {
    const adapter = createDidiAdapter('didi.intern');
    expect(adapter.metadata.capabilities.detail).toBe('required');
    const { fetchDetail, ...withoutDetail } = adapter;
    expect(fetchDetail).toBeTypeOf('function');
    expect(() => {
      new AdapterRegistry().register(withoutDetail);
    }).toThrow('requires fetchDetail');
    expect(() => {
      new AdapterRegistry().register(adapter);
    }).not.toThrow();
  });
  for (const key of Object.keys(didiSites) as DidiKey[]) {
    it(`${key}: shared contract, safe normalization, single-page health`, async () => {
      const adapter = createDidiAdapter(key);
      const ctx = context(key);
      const raw = listed(key);

      const { job, discovered, detail } = await checkSource(
        () => createDidiAdapter(key),
        ctx,
        [raw.id],
        fixture,
        true,
      );
      expect(job.recruitmentCategory).toBe(
        didiSites[key].channel === 'intern' ? 'internship' : didiSites[key].channel,
      );
      expect(job.description).toContain('合成测试');
      if (key === 'didi.intern') expect(job.locations).toEqual([]);
      expect((await adapter.healthCheck(ctx)).status).toBe('healthy');
      if (key !== 'didi.social')
        expect(ctx.page?.collect).toHaveBeenLastCalledWith(
          expect.objectContaining({ maximumPages: 1 }),
        );
      await expect(async () =>
        adapter.normalize({ discovered: { ...discovered, externalJobId: 'wrong' }, detail }, ctx),
      ).rejects.toMatchObject({ category: 'parse_changed' });
    });

    it(`${key}: checks actual pagination, sampling and verified zero`, () => {
      const job = listed(key);
      const first = { page: 1, url: didiSites[key].entry, total: 2, capturedAt: 0, records: [job] };
      const id = key === 'didi.social' ? '900000001' : '018f0000-0000-7000-8000-000000000777';
      const second = { ...first, page: 2, records: [{ ...job, id }] };
      checkBrowserPages(
        { coverage: 'complete', pages: [first, second] },
        (value) => validateDidiCollection(value, key, 1).coverage,
      );
    });
  }
  it('uses fixed capacity and explicit bounded first/last selection', () => {
    expect(() => didiConfigSchema('didi.social').parse({ pageSize: 50 })).toThrow();
    expect(() => didiConfigSchema('didi.intern').parse({ keyword: '研发' })).toThrow();
    expect(didiPageNumbers(1036, 100, 2, 'first-last')).toEqual([1, 11]);
    expect(didiPageNumbers(151, 30, 3, 'first-last')).toEqual([1, 3, 6]);
    expect(didiPageNumbers(0, 30, 2, 'first-last')).toEqual([1]);
  });
  it('rejects business failures, wrong org/channel/detail, missing bodies and invalid dates', async () => {
    expect(() => parseDidiPage({ meta: { code: 10039 }, data: null }, 'didi.social')).toThrow(
      'anonymous',
    );
    expect(() =>
      parseDidiPage({ meta: { code: 1 }, data: { total: 0, items: [] } }, 'didi.social'),
    ).toThrow();
    expect(() => parseDidiPage({ data: 'encrypted' }, 'didi.intern')).toThrow();
    expect(() =>
      parseDidiPage({ jobStats: { orgId: 'other', total: 0 }, jobs: [] }, 'didi.intern'),
    ).toThrow();
    expect(() =>
      parseDidiPage(
        { jobStats: { orgId: 'didiglobal', total: 1 }, jobs: [fixture.campus] },
        'didi.intern',
      ),
    ).toThrow();
    expect(() =>
      parseDidiDetail(
        { ...fixture.intern, id: '018f0000-0000-7000-8000-000000000777', jobDescription: '正文' },
        'didi.intern',
        listed('didi.intern'),
      ),
    ).toThrow();
    expect(() =>
      parseDidiDetail(
        { ...fixture.intern, publishedAt: '2026-02-30T10:00:00', jobDescription: '正文' },
        'didi.intern',
        listed('didi.intern'),
      ),
    ).toThrow();
    const adapter = createDidiAdapter('didi.intern');
    const ctx = context('didi.intern');
    const job = listed('didi.intern');
    await expect(async () =>
      adapter.normalize(
        {
          discovered: {
            externalJobId: job.id,
            sourceUrl: `${didiSites['didi.intern'].detail}${job.id}`,
            raw: job,
          },
          detail: null,
        },
        ctx,
      ),
    ).rejects.toMatchObject({ category: 'parse_changed' });
    const { page: ignored, ...without } = ctx;
    expect(ignored).toBeDefined();
    await expect(collectDiscovery(adapter.discover(without))).rejects.toMatchObject({
      category: 'access_blocked',
    });
    expect((await adapter.healthCheck(without)).errorCategory).toBe('access_blocked');
  });
  it('strips unknown fields and normalizes HTML/entities with China timezone', () => {
    const job = parseDidiDetail(
      {
        ...fixture.intern,
        jobDescription: '<p>A &amp; B</p><script>bad()</script>&#x4e2d;&#25991;',
        internalOnly: 'do not persist',
      },
      'didi.intern',
      listed('didi.intern'),
    );
    expect(job.description).toBe('A & B\n中文');
    expect(job.publishedAt).toBe(Date.parse('2026-09-11T03:18:33Z'));
    expect(job).not.toHaveProperty('internalOnly');
    expect(didiText('<style>bad</style>A<br>B')).toBe('A\nB');
    expect(() => parseDidiJob({ ...job, channel: 'social' }, 'didi.intern')).toThrow();
  });
});
