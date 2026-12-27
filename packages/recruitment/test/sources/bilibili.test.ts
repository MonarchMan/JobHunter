import { assertExamples } from '../../../../scripts/test/examples.js';
import { createContext, checkSource, readSample } from './offline-http.js';
import {
  collectDiscovery,
  type DiscoverContext,
  type SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  bilibiliDescriptionText,
  bilibiliCampusProtocol,
  bilibiliCampusConfigSchema,
  createBilibiliCampusAdapter,
  createBilibiliInternAdapter,
  createBilibiliSocialAdapter,
  bilibiliSocialConfigSchema,
  parseBilibiliSocialJob,
  parseBilibiliSocialPage,
  parseBilibiliSocialRequest,
  type BilibiliSocialConfig,
} from '../../src/sources/index.js';

const social = {
  parseJob: parseBilibiliSocialJob,
  parsePage: parseBilibiliSocialPage,
  parseRequest: parseBilibiliSocialRequest,
};

// 三个渠道走同一采集流程，独立校验各自的请求、职位性质和落地地址。
for (const [channel, create, category, employmentType, id] of [
  ['campus', createBilibiliCampusAdapter, 'campus', '全职', '900000010'],
  ['intern', createBilibiliInternAdapter, 'internship', '实习', '900000010'],
  ['social', createBilibiliSocialAdapter, 'social', '全职', '28968'],
] as const) {
  const { parseJob, parsePage, parseRequest } =
    channel === 'social' ? social : bilibiliCampusProtocol(channel);
  const schema = channel === 'social' ? bilibiliSocialConfigSchema : bilibiliCampusConfigSchema;
  const config = schema.parse({ pageSize: 1 });
  const sample = await readSample(`bilibili/${channel}/job.json`);
  const job = parseJob(sample);
  const url = `https://jobs.bilibili.com/${channel === 'social' ? 'social' : 'campus'}/positions`;
  const discovered = { externalJobId: job.id, sourceUrl: `${url}/${job.id}`, raw: job };
  const first = { page: 1, url, records: [job], total: 2, capturedAt: 0 };
  const last = { ...first, page: 2, records: [{ ...job, id: '900000001' }] };
  const collection: SourcePageCollection = { coverage: 'complete', pages: [first, last] };

  /** 注入固定采样客户端，任何 HTTP 或页面导航都会使离线测试失败。 */
  function context(
    value: SourcePageCollection = collection,
  ): DiscoverContext<BilibiliSocialConfig> {
    return {
      ...createContext('bilibili.' + channel, config)(),
      page: {
        snapshot: () => Promise.reject(new Error('Offline test must not navigate.')),
        collect: vi.fn().mockResolvedValue(value),
      },
    };
  }

  describe(`Bilibili ${channel} contract`, () => {
    if (channel === 'campus') {
      it('逐页交付也先校验渠道和连续页码，保留完整覆盖统计', async () => {
        const discover = (
          pages: SourcePageCollection['pages'],
        ): ReturnType<typeof collectDiscovery> =>
          collectDiscovery(
            create().discover({
              ...context(),
              page: {
                snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
                collect: async (request) => {
                  if (!request.onPage) throw new Error('No page consumer');
                  for (const item of pages) await request.onPage(item);
                  return { coverage: 'complete', pages: [] };
                },
              },
            }),
          );
        expect(await discover(collection.pages)).toEqual(
          await collectDiscovery(create().discover(context())),
        );
        expect(await discover([first, { ...last, page: 3 }])).toMatchObject({
          completion: { coverage: 'partial' },
        });
        await expect(discover([first, { ...last, records: [{ id: 'bad' }] }])).rejects.toThrow();
      });
    }
    if (channel === 'intern') {
      it('accepts internships from both recruitment systems and normalizes the mixed collection', async () => {
        const mixed = parsePage({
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
        const adapter = create();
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
    }
    it('执行共享适配器契约并验证渠道职位字段和请求间隔', async () => {
      const ctx = context();
      const normalized = await checkSource(create, ctx, [job.id, '900000001'], sample);
      expect(normalized.job).toMatchObject({
        externalJobId: id,
        recruitmentCategory: category,
        employmentType,
        locations: ['上海'],
        publishedAt: Date.parse('2026-09-09T13:21:06Z'),
        detailUrl: `${url}/${id}`,
      });
      expect(normalized.job.description).toContain('工作要求');
      expect(ctx.page?.collect).toHaveBeenCalledWith(
        expect.objectContaining({
          pageSize: 1,
          minimumRequestIntervalMs: 5000,
          responseShape: `bilibili-${channel}`,
        }),
      );
    });

    assertExamples([
      ['duplicate', [first, { ...last, records: first.records }], 'complete'],
      ['short', [first, { ...last, records: [] }], 'complete'],
      ['missing', [last], 'partial'],
      ['total', [first, { ...last, total: 3 }], 'complete'],
      ['page', [first, { ...last, page: 1 }], 'partial'],
    ] as const)('校验分页边界 %s', async (_name, pages, coverage) => {
      const result = await collectDiscovery(create().discover(context({ ...collection, pages })));
      expect(result.completion.coverage).toBe(coverage);
      expect(result.completion.diagnostics?.absenceReliable).toBe(false);
    });

    it('区分抽样、明确零结果和无依据的空列表', async () => {
      const adapter = create();
      const sampled = await collectDiscovery(
        adapter.discover(
          context({
            ...collection,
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

    it('拒绝跨渠道记录、异常字段与不可用会话', async () => {
      if (channel === 'intern') {
        expect(() => parseJob({ ...job, recruitType: 2 })).toThrow();
        expect(() => parseJob({ ...job, recruitType: null })).toThrow();
        for (const recruitType of [0, 1]) {
          expect(() =>
            parsePage({
              code: 0,
              data: { total: 1, list: [{ ...job, recruitType, positionTypeName: '全职' }] },
            }),
          ).toThrow('schema changed');
        }
      } else {
        expect(() => parseJob({ ...job, recruitType: channel === 'social' ? 1 : 0 })).toThrow();
      }
      expect(() => parseJob({ ...job, positionDescription: '' })).toThrow();
      expect(() => parsePage({ code: -101, data: null, message: 'private session' })).toThrow(
        'anonymous session',
      );
      expect(() => parsePage({ code: 1, data: { total: 0, list: [] } })).toThrow('schema changed');
      expect(() => parsePage('<html>verification</html>')).toThrow('schema changed');
      expect(parsePage({ code: 0, data: { total: 0, list: [job] } })).toMatchObject({
        total: 0,
        records: [{ id: job.id }],
      });
      const { page: _page, ...withoutBrowser } = context();
      expect(_page).toBeDefined();
      await expect(async () =>
        collectDiscovery(create().discover(withoutBrowser)),
      ).rejects.toMatchObject({ category: 'access_blocked' });
      expect((await create().healthCheck(withoutBrowser)).errorCategory).toBe('access_blocked');
    });

    it('丢弃非公开字段，拒绝额外筛选且忽略响应的参考页数', () => {
      const result = parsePage({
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
      const workType = channel === 'intern' ? '0' : '3';
      const body = {
        pageNum: 1,
        pageSize: 50,
        recruitType: channel === 'social' ? 0 : null,
        workTypeList: [workType],
        positionTypeList: [workType],
        positionName: '',
        postCode: [],
        postCodeList: [],
        workLocationList: [],
        deptCodeList: [],
        practiceTypes: [],
        onlyHotRecruit: 0,
      };
      expect(parseRequest(body)).toEqual({ pageNum: 1, pageSize: 50 });
      expect(() => parseRequest({ ...body, onlyHotRecruit: 1 })).toThrow();
      expect(() => parseRequest({ ...body, workLocationList: ['上海'] })).toThrow();

      if (channel !== 'social') {
        expect(() => parseRequest({ ...body, practiceTypes: ['1'] })).toThrow();
        expect(() => parseRequest({ ...body, positionTypeList: ['9'] })).toThrow();
      }
      expect(() => schema.parse({ pageSize: 101 })).toThrow();
    });
    it('还原正文与实体，拒绝越界的发布日期', async () => {
      expect(
        bilibiliDescriptionText(
          '<p>A &amp; B<br/>C</p><script>bad()</script><style>bad</style>&#x4e2d;&#25991;&nbsp;',
        ),
      ).toBe('A & B\nC\n中文');

      await expect(async () =>
        create().normalize(
          {
            discovered: { ...discovered, raw: { ...job, pushTime: '2026-02-30 01:00:00' } },
            detail: null,
          },
          context(),
        ),
      ).rejects.toMatchObject({ category: 'parse_changed' });
    });
    it('健康检查只采集一页', async () => {
      const ctx = context();
      const health = await create().healthCheck(ctx);
      expect(health.status).toBe('healthy');
      expect(ctx.page?.collect).toHaveBeenCalledWith(expect.objectContaining({ maximumPages: 1 }));
    });
  });
}
