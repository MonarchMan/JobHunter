import {
  createContext,
  checkSource,
  readSample,
  sampleClient,
  checkHttpPages,
} from './offline-http.js';
import { collectDiscovery, type DiscoverContext } from '@jobhunter/recruitment/source-contracts';
import { describe, it, expect } from 'vitest';
import {
  createMihoyoAdapter,
  mihoyoSites,
  mihoyoConfigSchema,
  mihoyoRequest,
  mihoyoUrl,
  parseMihoyoJob,
  parseMihoyoPage,
  parseMihoyoDetail,
  type MihoyoConfig,
  type MihoyoKey,
  type MihoyoDetail,
} from '../../src/sources/index.js';

const fixture = (await readSample('mihoyo/jobs.json')) as Record<
  'social' | 'intern' | 'campus',
  MihoyoDetail
>;
/** 合成公开响应，与真实用户或职位正文无关。 */
function envelope(data: unknown): unknown {
  return { code: 0, success: true, data };
}
/** 合成具有回显的分页响应。 */
function page(records: unknown[], total = records.length, pageNo = 1): unknown {
  return envelope({ list: records, total, pageNo, pageSize: 100 });
}
/** 测试 HTTP 仅返回 fixture，列表和详情均使用生产请求路径。 */
function context(
  key: MihoyoKey,
  response?: (page: number) => unknown,
): DiscoverContext<MihoyoConfig> {
  const job = fixture[mihoyoSites[key].channel];
  return createContext(
    key,
    mihoyoConfigSchema.parse({}),
  )(
    sampleClient((request) => {
      if (request.url.endsWith('/info')) return envelope(job);
      const body = JSON.parse(request.body ?? '{}') as { pageNo: number };
      return response ? response(body.pageNo) : page([job]);
    }),
  );
}
it('expands overlapping directions without a city restriction and keeps unknown types for detail', () => {
  const adapter = createMihoyoAdapter('mihoyo.intern');
  const row = { ...fixture.intern, title: '游戏测试工程师实习生', competencyType: '质量管理类' };
  expect(adapter.categoryId?.(row)).toBe('4');
  expect(adapter.listFamily?.(row)).toBe('测试');
  expect(adapter.listFamily?.({ ...row, competencyType: '新增类型' })).toBeNull();
  const request = mihoyoRequest('mihoyo.intern', context('mihoyo.intern'), 2, undefined, [
    '1',
    '4',
  ]);
  expect(JSON.parse(request.body ?? '{}')).toEqual({
    pageNo: 2,
    pageSize: 100,
    hireType: 1,
    channelDetailIds: [1],
    jobNatures: [3],
    competencyTypes: ['1', '4'],
  });
});

/** 不同 ID 的分页样本，用于检测重复和短页。 */
function rows(start: number, count: number): MihoyoDetail[] {
  return Array.from({ length: count }, (_, i) => ({
    ...fixture.social,
    id: String(900000 + start + i),
  }));
}
describe('Mihoyo protocol and required detail (SWT-019)', () => {
  it('includes official third-party social positions without presenting them as direct employment', async () => {
    const detail = parseMihoyoDetail(
      envelope({ ...fixture.social, jobNatureId: 5, jobNature: '第三方编制' }),
      'mihoyo.social',
      fixture.social.id,
    );
    const normalized = await createMihoyoAdapter('mihoyo.social').normalize(
      {
        discovered: {
          externalJobId: detail.id,
          sourceUrl: mihoyoUrl('mihoyo.social', detail.id),
          raw: parseMihoyoJob(detail, 'mihoyo.social'),
        },
        detail,
      },
      context('mihoyo.social'),
    );
    expect(normalized.job.employmentType).toBe('第三方编制');
    expect(normalized.job.recruitmentCategory).toBe('social');
    expect(() => parseMihoyoJob(detail, 'mihoyo.campus')).toThrow();
  });

  it('accepts the official other employment type for social positions', () => {
    const job = parseMihoyoJob(
      { ...fixture.social, id: '9509', jobNatureId: 6, jobNature: '其他' },
      'mihoyo.social',
    );
    expect(job.jobNature).toBe('其他');
    expect(() =>
      parseMihoyoJob({ ...fixture.social, id: '9509', jobNatureId: 6 }, 'mihoyo.campus'),
    ).toThrow();
  });
  for (const key of Object.keys(mihoyoSites) as MihoyoKey[]) {
    const job = fixture[mihoyoSites[key].channel];
    it(`${key}: uses official filters and requires a matching public detail`, async () => {
      const ctx = context(key);
      const request = mihoyoRequest(key, ctx, 2);
      expect(JSON.parse(request.body ?? '{}')).toEqual({
        channelDetailIds: [1],
        hireType: job.hireType,
        ...(job.hireType === 1 ? { jobNatures: [job.jobNatureId] } : {}),
        pageNo: 2,
        pageSize: 100,
      });
      expect(request.headers).toEqual({ 'Content-Type': 'application/json' });
      const adapter = createMihoyoAdapter(key);
      if (!adapter.fetchDetail) throw new Error('Required detail missing.');
      const normalized = await checkSource(
        () => createMihoyoAdapter(key),
        ctx,
        [job.id],
        fixture,
        true,
      );
      const { discovered } = normalized;
      expect(normalized.job.recruitmentCategory).toBe(
        mihoyoSites[key].channel === 'intern' ? 'internship' : mihoyoSites[key].channel,
      );
      expect(normalized.job.description).toBe(
        `工作职责\n${job.description}\n\n任职要求\n${job.jobRequire}`,
      );
      expect(normalized.job.publishedAt).toBeNull();
      expect(() => adapter.normalize({ discovered, detail: null }, ctx)).toThrow();
      await expect(
        adapter.fetchDetail({ ...discovered, externalJobId: '999' }, ctx),
      ).rejects.toThrow();
    });
  }

  it('验证分页偏移、末页和首尾采样', () =>
    checkHttpPages(
      createMihoyoAdapter('mihoyo.social'),
      (response) => context('mihoyo.social', response),
      (start, count, total, number) => page(rows(start, count), total, number),
    ));
  it('validates page echoes, business envelopes and recruitment boundaries', () => {
    for (const bad of [
      page([], 0, 2),
      envelope({ list: [], total: 0, pageNo: 1, pageSize: 20 }),
      { code: 0, success: false },
      '<html>verify</html>',
    ])
      expect(() => parseMihoyoPage(bad, 'mihoyo.social', 1)).toThrow();
    for (const overrides of [
      { channelDetailIds: [2] },
      { jobNatureId: 3 },
      { jobNature: '实习' },
      { id: '../x' },
    ])
      expect(() => parseMihoyoJob({ ...fixture.social, ...overrides }, 'mihoyo.social')).toThrow();
    for (const overrides of [
      { hireType: 1 },
      { id: '999' },
      { description: undefined, jobRequire: '' },
      { jobRequire: null },
      { status: 0 },
    ])
      expect(() =>
        parseMihoyoDetail(
          envelope({ ...fixture.social, ...overrides }),
          'mihoyo.social',
          fixture.social.id,
        ),
      ).toThrow();
    expect(() => mihoyoUrl('mihoyo.social', '../x')).toThrow();
    expect(() => mihoyoConfigSchema.parse({ pageSize: 10 })).toThrow();
  });
  it('skips only verified open details with both body fields blank', () => {
    const key = 'mihoyo.social';
    const blank = { ...fixture.social, description: '', jobRequire: ' \n ' };
    const detail = parseMihoyoDetail(envelope(blank), key, blank.id);
    expect(createMihoyoAdapter(key).hasMissingOfficialBody?.(detail)).toBe(true);
    expect(() => parseMihoyoDetail(envelope(blank), key, '999')).toThrow('identity');
    expect(() => parseMihoyoDetail(envelope({ ...blank, status: 0 }), key, blank.id)).toThrow(
      'not open',
    );
  });
  it('preserves the only published body without adding an empty heading', async () => {
    const key = 'mihoyo.intern';
    const job = parseMihoyoJob(fixture.intern, key);
    const discovered = { externalJobId: job.id, sourceUrl: mihoyoUrl(key, job.id), raw: job };
    const body = '维护测试环境，并能定位测试失败原因。';
    for (const fields of [
      { description: body, jobRequire: ' \n ' },
      { description: '', jobRequire: body },
    ]) {
      const detail = parseMihoyoDetail(envelope({ ...fixture.intern, ...fields }), key, job.id);
      expect(createMihoyoAdapter(key).hasMissingOfficialBody?.(detail)).toBe(false);
      await expect(
        createMihoyoAdapter(key).normalize({ discovered, detail }, context(key)),
      ).resolves.toMatchObject({
        job: { description: body },
        provenance: { description: fields.description ? '$.description' : '$.jobRequire' },
      });
    }
  });
  it('separates legitimate zero, health failure and first-page-only checks', async () => {
    const adapter = createMihoyoAdapter('mihoyo.social');
    const calls: number[] = [];
    const ctx = context('mihoyo.social', (p) => {
      calls.push(p);
      return page(rows(0, 100), 100, p);
    });
    expect((await adapter.healthCheck(ctx)).status).toBe('healthy');
    expect(calls).toEqual([1]);
    const zero = context('mihoyo.social', () => page([]));
    expect((await collectDiscovery(adapter.discover(zero))).completion.coverage).toBe('complete');
    expect((await adapter.healthCheck(zero)).status).toBe('degraded');
    const bad = context('mihoyo.social', () => ({
      code: -3,
      success: false,
      message: 'private upstream message',
    }));
    expect((await adapter.healthCheck(bad)).errorCategory).toBe('access_blocked');
    await expect(collectDiscovery(adapter.discover(bad))).rejects.toMatchObject({
      category: 'access_blocked',
    });
    expect(JSON.stringify(await adapter.healthCheck(bad))).not.toContain('private upstream');
  });
  it('does not retain internal fields or list summaries as detail and leaves unknown city unset', async () => {
    const job = parseMihoyoJob(
      { ...fixture.social, jobSummary: 'not a full JD', hadDelivery: 1 },
      'mihoyo.social',
    );
    expect(job).not.toHaveProperty('description');
    expect(job).not.toHaveProperty('hadDelivery');
    expect(job).not.toHaveProperty('jobSummary');
    const detail = parseMihoyoDetail(
      envelope({ ...fixture.social, addressDetailList: [], hadDelivery: 1 }),
      'mihoyo.social',
      job.id,
    );
    expect(detail).not.toHaveProperty('hadDelivery');
    const normalized = await createMihoyoAdapter('mihoyo.social').normalize(
      {
        discovered: {
          externalJobId: job.id,
          sourceUrl: mihoyoUrl('mihoyo.social', job.id),
          raw: job,
        },
        detail,
      },
      context('mihoyo.social'),
    );
    expect(normalized.job.locations).toEqual([]);
  });
});
