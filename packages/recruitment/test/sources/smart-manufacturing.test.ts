import { describe, expect, it, vi } from 'vitest';
import type { Page } from 'playwright';
import { parseId } from '@jobhunter/common/domain';
import type {
  DiscoveryEvent,
  DiscoveredJob,
  DiscoverContext,
  SourceHttpRequest,
  SourceHttpResponse,
  SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { composeSourceRuntime } from '../../src/sources/catalog/runtime.js';
import { smartManufacturingRuntime } from '../../src/sources/catalog/industries/smart-manufacturing-runtime.js';
import { collectDjiPages } from '../../src/tasks/dji-browser.js';
import { djiSites, parseDjiPage } from '../../src/sources/companies/dji/protocol.js';
import { manufacturingFixtures as f } from '../fixtures/smart-manufacturing.js';

const runtime = composeSourceRuntime([smartManufacturingRuntime]);

/** 使用实际注册的适配器与合成响应，不访问官网或用户数据库。 */
function context(
  key: string,
  reply: (request: SourceHttpRequest) => unknown,
): DiscoverContext<unknown> {
  return {
    companyId: parseId('018f0000-0000-7000-8000-000000000127', 'Company'),
    sourceId: parseId('018f0000-0000-7000-8000-000000000401', 'JobSource'),
    requestId: 'manufacturing-fixture',
    signal: new AbortController().signal,
    timeoutMs: 1000,
    cursor: null,
    config: runtime.registry.resolve(key, {}).config,
    http: {
      request: <T>(request: SourceHttpRequest) =>
        Promise.resolve({
          status: 200,
          url: request.url,
          headers: new Headers(),
          body: reply(request),
        } as SourceHttpResponse<T>),
    },
  };
}

/** 完整消费发现事件，让重复页和空页边界参与断言。 */
async function discover(
  key: string,
  ctx: DiscoverContext<unknown>,
): Promise<{
  jobs: DiscoveredJob[];
  complete: Extract<DiscoveryEvent, { type: 'complete' }> | undefined;
}> {
  const jobs: DiscoveredJob[] = [];
  let complete: Extract<DiscoveryEvent, { type: 'complete' }> | undefined;
  for await (const event of runtime.registry.resolve(key, {}).adapter.discover(ctx)) {
    if (event.type === 'job') jobs.push(event.job);
    if (event.type === 'complete') complete = event;
  }
  return { jobs, complete };
}

/** 海康两个系统具有相同的公开成功 envelope。 */
function hik(data: unknown): { status: number; success: boolean; data: unknown } {
  return { status: 200, success: true, data };
}

describe('smart manufacturing public source contracts (MFG-001..006)', () => {
  it('registers six companies and preserves full bodies, verified categories and company-scoped details', async () => {
    expect(runtime.catalog).toHaveLength(18);
    expect(runtime.registry.keys()).toHaveLength(17);
    expect(new Set(runtime.catalog.map((entry) => entry.company.slug))).toEqual(
      new Set(['dji', 'inovance', 'hikrobot', 'estun', 'lead', 'unitree']),
    );
    expect(
      runtime.catalog
        .filter((entry) => !entry.channel.enabledByDefault)
        .map((entry) => entry.channel.slug),
    ).toEqual(['unitree-intern', 'unitree-campus']);
    for (const key of runtime.registry.keys()) {
      const adapter = runtime.registry.resolve(key, {}).adapter;
      expect(adapter.metadata.defaultRateLimit).toEqual({ requestsPerMinute: 60, burst: 1 });
      const channel = key.split('.')[1];
      const expected = channel === 'intern' ? 'internship' : channel;
      let ctx = context(key, (request) => {
        if (/^(estun|lead)\./.test(key)) {
          const categoryId = channel === 'intern' ? '3' : channel === 'campus' ? '2' : '1';
          expect(JSON.parse(request.body ?? '{}')).toMatchObject({
            PageIndex: 0,
            Category: [categoryId],
          });
          return { Code: 200, Count: 1, Data: [{ ...f.beisen, CategoryId: categoryId }] };
        }
        if (key.startsWith('inovance.')) {
          const type = channel === 'intern' ? '5' : channel === 'campus' ? '1' : '2';
          expect(JSON.parse(request.body ?? '{}')).toMatchObject({
            pageNum: 1,
            recruitTypes: [Number(type)],
          });
          return { code: 200, data: { total: 1, records: [{ ...f.inovance, recruitType: type }] } };
        }
        if (key === 'unitree.social') return { code: 100, data: { count: 1, items: [f.unitree] } };
        if (key === 'hikrobot.social' || key === 'hikrobot.intern.social') {
          if (request.method === 'POST') {
            expect(JSON.parse(request.body ?? '{}')).toMatchObject({
              companyId: '581c0c7064c04f2cb02aae8ede1881d1',
              recruitType: channel === 'intern' ? '3' : '1',
            });
            return hik({ total: 1, list: [{ postSecureId: f.hikSocial.adIdStr }] });
          }
          return hik({ ad: f.hikSocial });
        }
        const row = {
          ...f.hikCampus,
          jobNature: channel === 'intern' ? '校招实习生' : '校招应届生',
        };
        if (request.method === 'POST') {
          expect(request.headers?.['content-type']).toContain('charset=UTF-8');
          expect(new URLSearchParams(request.body).get('adNeedDept')).toBe('海康机器人');
          return hik({ total: 1, list: [row] });
        }
        if (request.url.includes('findAdDeptsByPosition'))
          return hik([{ needDeptName: '海康机器人' }]);
        return hik({ ...row, adNeedDept: undefined });
      });
      if (key.startsWith('dji.'))
        ctx = {
          ...ctx,
          page: {
            snapshot: () => {
              throw new Error('Unused');
            },
            collect: (request) => {
              expect(request.responseShape).toBe('dji-moka');
              return Promise.resolve({
                coverage: 'complete',
                pages: [{ page: 1, url: request.url, records: [f.dji], total: 1, capturedAt: 1 }],
              });
            },
          },
        };
      const { jobs, complete } = await discover(key, ctx);
      expect(complete?.coverage, key).toBe('complete');
      expect(jobs, key).toHaveLength(1);
      const job = jobs[0];
      if (!job) throw new Error('Missing synthesized job');
      const detail = adapter.fetchDetail ? await adapter.fetchDetail(job, ctx) : null;
      const normalized = await adapter.normalize({ discovered: job, detail }, ctx);
      expect(normalized.job.description, key).toContain('合成研发职责');
      expect(normalized.job.description, key).toContain('任职要求');
      expect(normalized.job.recruitmentCategory, key).toBe(expected);
      expect(normalized.job.detailUrl).toMatch(/^https:\/\//);
      if (key === 'unitree.social') {
        expect(adapter.metadata.recruitmentType).toBe('social');
        expect(normalized.sourcePrivateJson).toMatchObject({ officialRecruitmentType: '1,2' });
        expect(normalized.provenance.recruitmentCategory).toContain('confirmed as social by user');
      }
    }
    // 合并岗位只纳入开放的机器人分支，拒绝其他主体和带关闭后缀的分支。
    const ctx = context('hikrobot.campus', (request) =>
      request.url.includes('findIdMerge')
        ? hik([
            { ...f.hikCampus, id: 'c'.repeat(32), mergeRootId: f.hikCampus.id, mergeType: 1 },
            {
              ...f.hikCampus,
              id: 'd'.repeat(32),
              mergeRootId: f.hikCampus.id,
              mergeType: 1,
              adNeedDept: '其他公司',
              postContent: '其他主体正文',
            },
            {
              ...f.hikCampus,
              id: 'e'.repeat(32),
              mergeRootId: f.hikCampus.id,
              mergeType: 1,
              adNeedDept: '海康机器人(已关闭)',
              postContent: '关闭分支正文',
            },
          ])
        : hik({
            ...f.hikCampus,
            mergeType: 2,
            postContent: null,
            postRequire: null,
            workPlace: null,
          }),
    );
    const detail = await runtime.registry.resolve('hikrobot.campus', {}).adapter.fetchDetail?.(
      {
        externalJobId: f.hikCampus.id,
        sourceUrl: `https://campushr.hikvision.com/JobDetails.html?id=${f.hikCampus.id}`,
        raw: {},
      },
      ctx,
    );
    expect(detail).toMatchObject({
      description: expect.stringContaining('合成研发职责') as unknown,
      locations: ['杭州市'],
    });
    expect(JSON.stringify(detail)).not.toMatch(/其他主体正文|关闭分支正文/);
  });

  it('rejects upstream errors and identity drift, detects stalled pagination and excludes paused DJI jobs only after checking raw pages', async () => {
    for (const key of [
      'inovance.campus',
      'estun.campus',
      'lead.social',
      'unitree.social',
      'hikrobot.campus',
      'hikrobot.social',
    ]) {
      await expect(
        discover(
          key,
          context(key, () => ({ code: 401, Code: 401, status: 401, data: null })),
        ),
      ).rejects.toThrow();
    }
    for (const row of [
      { ...f.inovance, recruitType: '2' },
      { ...f.inovance, jobDescription: '<p></p>', jobRequirement: null },
      { ...f.inovance, adId: '' },
    ])
      await expect(
        discover(
          'inovance.campus',
          context('inovance.campus', () => ({ code: 200, data: { total: 1, records: [row] } })),
        ),
      ).rejects.toThrow();
    const full = Array.from({ length: 20 }, (_, index) => ({
      ...f.inovance,
      adId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    }));
    const stalled = await discover(
      'inovance.campus',
      context('inovance.campus', () => ({ code: 200, data: { total: 40, records: full } })),
    );
    expect(stalled.complete).toMatchObject({
      coverage: 'partial',
      diagnostics: { reason: 'pagination_not_advanced', absenceReliable: false },
    });
    expect(() =>
      parseDjiPage({
        jobStats: { orgId: 'dji', total: 1 },
        jobs: [{ ...f.dji, orgId: 'different' }],
      }),
    ).toThrow();
    const adapter = runtime.registry.resolve('hikrobot.social', {}).adapter;
    const ctx = context('hikrobot.social', () =>
      hik({ ad: { ...f.hikSocial, adIdStr: 'f'.repeat(32) } }),
    );
    await expect(
      adapter.fetchDetail?.(
        { externalJobId: f.hikSocial.adIdStr, sourceUrl: 'https://job.hikrobotics.com/', raw: {} },
        ctx,
      ),
    ).rejects.toThrow(/identity/);
    const request: SourcePageCollectionRequest = {
      sourceKey: 'dji.social',
      requestId: 'fixture',
      url: djiSites.social,
      allowedHosts: ['apply.careers.dji.com'],
      signal: new AbortController().signal,
      timeoutMs: 30000,
      maximumPages: 10,
      maximumResponseBytes: 1000000,
      pageSize: 30,
      listEndpointPath: '/api/outer/ats-apply/website/jobs/v2',
      responseShape: 'dji-moka',
    };
    const fakePage = {
      goto: vi.fn(),
      url: () => djiSites.social,
      waitForFunction: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
      evaluate: vi.fn().mockResolvedValue({
        jobStats: { orgId: 'dji', total: 2 },
        jobs: [f.dji, { ...f.dji, id: '00000000-0000-4000-8000-000000000002', status: 'pause' }],
      }),
    };
    await expect(
      collectDjiPages(fakePage as unknown as Page, { ...request, url: 'https://example.com' }, {}),
    ).rejects.toThrow(/identity/);
    const collected = await collectDjiPages(fakePage as unknown as Page, request, {});
    expect(collected.pages[0]?.records).toHaveLength(1);
    expect(collected.diagnostics).toMatchObject({
      expectedCount: 1,
      absenceReliable: true,
      pageCounts: [{ page: 1, total: 2, returned: 2, duplicateIds: 0 }],
    });
    expect(fakePage.close).toHaveBeenCalled();
  });
});
