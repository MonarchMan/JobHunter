import { assertExamples } from '../../../../scripts/test/examples.js';
import { errors, type Page } from 'playwright';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  invokeKuaishouRuntime,
  kuaishouRuntimeReady,
  kuaishouSite,
  type KuaishouKey,
} from '@jobhunter/recruitment';
import type {
  SourcePageCollectionRequest,
  SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';
import type { BrowserSourceOptions } from '@jobhunter/recruitment/tasks/browser-source';
import { collectKuaishouPages } from '../../src/sources/companies/kuaishou/browser.js';

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn().mockResolvedValue(undefined) }));

/** 所有岗位/字典均为合成协议样本，页面不访问网络。 */
function harness(
  key: KuaishouKey = 'kuaishou.social',
  overrides: Partial<SourcePageCollectionRequest> = {},
): {
  request: SourcePageCollectionRequest;
  page: Record<'goto' | 'waitForFunction' | 'close' | 'isClosed', ReturnType<typeof vi.fn>> & {
    evaluate: ReturnType<
      typeof vi.fn<
        (fn: unknown, input: Parameters<typeof invokeKuaishouRuntime>[0]) => Promise<unknown>
      >
    >;
  };
  run: (options?: BrowserSourceOptions) => Promise<SourcePageCollection>;
} {
  const site = kuaishouSite(key);
  const request: SourcePageCollectionRequest = {
    sourceKey: key,
    requestId: 'fixture',
    url: site.entry,
    allowedHosts: [site.host],
    signal: new AbortController().signal,
    timeoutMs: 1000,
    maximumPages: 100,
    maximumResponseBytes: 2 * 1024 * 1024,
    pageSize: 1,
    listEndpointPath: site.endpoint,
    responseShape: 'kuaishou-jobs',
    ...overrides,
  };
  const page = {
    goto: vi.fn().mockResolvedValue(undefined),
    waitForFunction: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    isClosed: vi.fn().mockReturnValue(false),
    evaluate: vi
      .fn()
      .mockImplementation((_fn: unknown, input: Parameters<typeof invokeKuaishouRuntime>[0]) => {
        if (input.operation === 'dictionaries')
          return Promise.resolve({
            code: 0,
            result: { workLocation: [{ code: 'beijing', name: '北京' }] },
          });
        if (input.operation === 'projects')
          return Promise.resolve({
            code: 0,
            result: {
              total: 1,
              list: [{ code: 'current', year: '2027', active: true, projectType: site.nature }],
            },
          });
        return Promise.resolve({
          code: 0,
          result: {
            total: 3,
            pageNum: input.pageNum,
            pageSize: 1,
            list:
              Number(input.pageNum) > 3
                ? []
                : [
                    {
                      id: input.pageNum,
                      name: '测试岗位',
                      description: '测试职责',
                      positionDemand: '测试要求',
                      positionNatureCode: site.nature,
                      recruitProjectCode: site.campus ? 'schoolr' : 'socialr',
                      ...(site.campus
                        ? {
                            recruitSubProjectCode: 'current',
                            workLocationDicts: [{ code: 'beijing', name: '北京' }],
                          }
                        : { workLocationsCode: ['beijing'] }),
                    },
                  ],
          },
        });
      }),
  };
  return {
    request,
    page,
    run: (options = {}) => collectKuaishouPages(page as unknown as Page, request, options),
  };
}

/** 释放每个合成样本独立使用的夹具状态。 */
function resetExampleFixture(): void {
  vi.unstubAllGlobals();
}
afterEach(resetExampleFixture);

describe('Kuaishou native browser lifecycle (SWT-011)', () => {
  assertExamples(
    ['duplicates', 'total-change', 'sampled', 'truncated'] as const,
    resetExampleFixture,
  )('records duplicates without replay and preserves real coverage limits: %s', async (mode) => {
    const h = harness();
    const original = h.page.evaluate.getMockImplementation();
    if (!original) throw new Error('Missing fixture implementation');
    const calls = new Map<number, number>();
    h.page.evaluate.mockImplementation(
      async (fn: unknown, input: Parameters<typeof invokeKuaishouRuntime>[0]) => {
        const response = (await original(fn, input)) as {
          result: { total: number; list: { id: number }[] };
        };
        if (input.operation === 'list' && input.pageNum) {
          const attempt = (calls.get(input.pageNum) ?? 0) + 1;
          calls.set(input.pageNum, attempt);
          if (input.pageNum === 3) {
            const job = response.result.list[0];
            if (!job) throw new Error('Missing fixture job');
            job.id = 1;
          }
          if (mode === 'total-change' && input.pageNum === 2) response.result.total = 4;
        }
        return response;
      },
    );
    const result = await h.run(
      mode === 'sampled'
        ? { maximumPages: 2, pageSampling: 'first-last' }
        : mode === 'truncated'
          ? { maximumPages: 3 }
          : {},
    );
    const reason =
      mode === 'sampled' ? 'sampled_pages' : mode === 'truncated' ? 'maximum_pages_reached' : null;
    expect(result.coverage).toBe(reason ? 'partial' : 'complete');
    expect(result.pages).toHaveLength(mode === 'sampled' ? 2 : mode === 'truncated' ? 3 : 4);
    expect([...calls.values()]).toEqual(result.pages.map(() => 1));
    expect(result.diagnostics).toMatchObject({
      reason,
      duplicateIds: 1,
      absenceReliable: false,
      totalChanged: mode === 'total-change',
      duplicateJobSamples: [{ id: '1', pages: [1, 3] }],
    });
  });

  assertExamples([false, true], resetExampleFixture)(
    'uses verified export shape when campus=%s, including modules absent from the chunk queue',
    async (campus) => {
      const call = vi.fn().mockResolvedValue({ code: 0 });
      /** 模拟主站已核验的原始 API 构造器，仅用于断言导出形态。 */
      class OfficialApi {
        public positionSimpleUsingGET = call;
      }
      const requireModule = Object.assign(
        vi
          .fn()
          .mockReturnValue(campus ? { a: { indexUsingPOST: call } } : { DefaultApi: OfficialApi }),
        { m: { './src/services/api/DefaultApi.ts': () => undefined } },
      );
      vi.stubGlobal('__jobhunterKuaishouRequire', requireModule);
      vi.stubGlobal('__jobhunterKuaishouApi', undefined);
      // 空 chunk 队列仍已由 runtime 接管，固定模块存在于 require.m 即可。
      vi.stubGlobal('webpackJsonp', { push: vi.fn() });
      expect(kuaishouRuntimeReady()).toBe(true);
      await invokeKuaishouRuntime({
        campus,
        operation: 'list',
        pageNum: 2,
        pageSize: 50,
        nature: 'C001',
        ...(campus ? { project: 'current' } : {}),
      });
      expect(requireModule).toHaveBeenCalledWith('./src/services/api/DefaultApi.ts');
      expect(call).toHaveBeenCalledWith(
        campus
          ? { pageNum: 2, pageSize: 50, recruitSubProjectCodes: ['current'] }
          : { pageNum: 2, pageSize: 50, positionNatureCode: 'C001', recruitProject: 'socialr' },
      );
      await invokeKuaishouRuntime({
        campus,
        operation: 'list',
        pageNum: 3,
        pageSize: 100,
        nature: 'C001',
        categoryIds: campus ? ['J1001', 'J1012'] : ['J0011'],
        ...(campus ? { project: 'current' } : {}),
      });
      expect(call).toHaveBeenLastCalledWith({
        pageNum: 3,
        pageSize: 100,
        ...(campus
          ? { recruitSubProjectCodes: ['current'], positionCategoryCodes: ['J1001', 'J1012'] }
          : {
              positionNatureCode: 'C001',
              recruitProject: 'socialr',
              positionCategoryCode: 'J0011',
            }),
      });
    },
  );

  it('retries when the official runtime is not ready and releases the page', async () => {
    const h = harness();
    h.page.waitForFunction.mockRejectedValue(new errors.TimeoutError('timeout'));
    await expect(h.run()).rejects.toMatchObject({
      category: 'temporary',
      message: 'Kuaishou official runtime did not become ready.',
    });
    expect(h.page.close).toHaveBeenCalledOnce();
  });

  assertExamples(['closed', 'aborted'] as const, resetExampleFixture)(
    'keeps %s readiness interruptions retryable',
    async (mode) => {
      const controller = new AbortController();
      const h = harness('kuaishou.social', { signal: controller.signal });
      h.page.goto.mockImplementation(() => {
        // 1、在导航之后模拟生命周期中断，不能把它误判为脚本协议错误。
        if (mode === 'closed') h.page.isClosed.mockReturnValue(true);
        else controller.abort();
      });
      h.page.waitForFunction.mockRejectedValue(new Error('interrupted'));
      await expect(h.run()).rejects.toMatchObject({ category: 'temporary' });
      expect(h.page.evaluate).not.toHaveBeenCalled();
      expect(h.page.close).toHaveBeenCalled();
    },
  );

  it('reports readiness script failures without retrying or exposing upstream content', async () => {
    const h = harness();
    h.page.waitForFunction.mockRejectedValue(new ReferenceError('__name is not defined; private'));
    await expect(h.run()).rejects.toMatchObject({
      category: 'parse_changed',
      message: 'Kuaishou official runtime readiness check failed.',
      cause: undefined,
    });
    expect(h.page.evaluate).not.toHaveBeenCalled();
    expect(h.page.close).toHaveBeenCalledOnce();
  });

  assertExamples(
    ['kuaishou.social', 'kuaishou.intern', 'kuaishou.intern.campus', 'kuaishou.campus'] as const,
    resetExampleFixture,
  )('%s isolates first/last and calls only native metadata/list operations', async (key) => {
    const h = harness(key);
    const result = await h.run({ maximumPages: 2, pageSampling: 'first-last' });
    expect(result.pages.map((p) => p.page)).toEqual([1, 3]);
    expect(result).toMatchObject({
      coverage: 'partial',
      diagnostics: { reason: 'sampled_pages', expectedCount: 3, duplicateIds: 0 },
    });
    expect(h.page.goto).toHaveBeenCalledWith(kuaishouSite(key).bootstrap, expect.anything());
    expect(h.page.evaluate.mock.calls.map((args) => args[1].operation)).toEqual([
      kuaishouSite(key).campus ? 'projects' : 'dictionaries',
      'list',
      'list',
    ]);
    expect(h.page.close).toHaveBeenCalledOnce();
  });
  it('only marks complete after all synthetic pages close and caps health to one', async () => {
    expect((await harness().run()).coverage).toBe('complete');
    const h = harness('kuaishou.social', { maximumPages: 1 });
    expect(
      (await h.run({ maximumPages: 2, pageSampling: 'first-last' })).pages.map((p) => p.page),
    ).toEqual([1]);
  });
  it('closes on runtime error, oversized response and cancellation without leaking errors', async () => {
    const h = harness();
    h.page.evaluate.mockRejectedValue(new Error('private upstream content'));
    await expect(h.run()).rejects.toMatchObject({
      category: 'parse_changed',
      message: 'Kuaishou official runtime call failed.',
    });
    expect(h.page.close).toHaveBeenCalledOnce();
    const large = harness('kuaishou.social', { maximumResponseBytes: 1 });
    await expect(large.run()).rejects.toMatchObject({ category: 'parse_changed' });
    expect(large.page.close).toHaveBeenCalledOnce();
    const aborted = harness('kuaishou.social', { signal: AbortSignal.abort() });
    await expect(aborted.run()).rejects.toMatchObject({ category: 'temporary' });
    expect(aborted.page.goto).not.toHaveBeenCalled();
    expect(aborted.page.close).toHaveBeenCalledOnce();
  });
  it('rejects wrong request identity before navigation', async () => {
    const h = harness('kuaishou.social', { url: 'https://example.com/' });
    await expect(h.run()).rejects.toMatchObject({ category: 'parse_changed' });
    expect(h.page.goto).not.toHaveBeenCalled();
  });
  it('requires original fixed module and uses a fixed operation/parameter allowlist', async () => {
    vi.stubGlobal('webpackJsonp', []);
    vi.stubGlobal('__jobhunterKuaishouRequire', undefined);
    vi.stubGlobal('__jobhunterKuaishouApi', undefined);
    expect(kuaishouRuntimeReady()).toBe(false);
    await expect(
      invokeKuaishouRuntime({
        campus: false,
        operation: 'list',
        pageNum: 1,
        pageSize: 50,
        nature: 'C001',
      }),
    ).rejects.toThrow('bridge changed');
    const call = vi.fn().mockResolvedValue({ code: 0 });
    vi.stubGlobal('__jobhunterKuaishouApi', { positionSimpleUsingGET: call });
    await invokeKuaishouRuntime({
      campus: false,
      operation: 'list',
      pageNum: 2,
      pageSize: 50,
      nature: 'C001',
    });
    expect(call).toHaveBeenLastCalledWith({
      pageNum: 2,
      pageSize: 50,
      positionNatureCode: 'C001',
      recruitProject: 'socialr',
    });
    await invokeKuaishouRuntime({
      campus: false,
      operation: 'list',
      pageNum: 3,
      pageSize: 50,
      nature: 'C002',
    });
    expect(call).toHaveBeenLastCalledWith({ pageNum: 3, pageSize: 50, positionNatureCode: 'C002' });
    await expect(invokeKuaishouRuntime({ campus: false, operation: 'projects' })).rejects.toThrow(
      'Unsupported',
    );
    await expect(
      invokeKuaishouRuntime({ campus: true, operation: 'list', pageNum: 1, pageSize: 50 }),
    ).rejects.toThrow('project is required');
  });
});
