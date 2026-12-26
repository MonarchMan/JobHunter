import { assertExamples } from '../../../../scripts/test/examples.js';
import { chromium, type Browser, type Page, type Response } from 'playwright';
import { createSourcePageClient } from '@jobhunter/recruitment/tasks/browser-source';
import type {
  SourcePageCollectionRequest,
  SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';
import { didiSites, didiMokaRuntimeReady, invokeDidiMoka } from '@jobhunter/recruitment';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectDidiMoka } from '../../src/sources/companies/didi/browser.js';

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn().mockResolvedValue(undefined) }));
/** 释放每个合成样本独立使用的夹具状态。 */
function resetExampleFixture(): void {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}
afterEach(resetExampleFixture);

/** 合成官网响应，不使用网络或真实会话。 */
function harness(overrides: Partial<SourcePageCollectionRequest> = {}): {
  page: Record<
    'goto' | 'url' | 'waitForFunction' | 'close' | 'isClosed' | 'evaluate' | 'on' | 'off',
    ReturnType<typeof vi.fn>
  >;
  run: () => Promise<SourcePageCollection>;
  request: SourcePageCollectionRequest;
} {
  const request: SourcePageCollectionRequest = {
    sourceKey: 'didi.intern',
    requestId: 'fixture',
    url: didiSites['didi.intern'].entry,
    allowedHosts: ['app.mokahr.com'],
    signal: new AbortController().signal,
    timeoutMs: 1000,
    maximumPages: 2,
    pageSampling: 'first-last',
    pageSize: 50,
    maximumResponseBytes: 2 * 1024 * 1024,
    listEndpointPath: '/api/outer/ats-apply/website/jobs/v2',
    responseShape: 'didi-moka',
    ...overrides,
  };
  const page = {
    on: vi.fn(),
    off: vi.fn(),
    goto: vi.fn().mockResolvedValue(undefined),
    url: vi.fn().mockReturnValue(request.url),
    waitForFunction: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    isClosed: vi.fn().mockReturnValue(false),
    evaluate: vi
      .fn()
      .mockImplementation((_fn: unknown, input: Parameters<typeof invokeDidiMoka>[0]) =>
        Promise.resolve({
          jobStats: { orgId: 'didiglobal', total: 101 },
          jobs: Array.from({ length: input.page === 3 ? 1 : 50 }, (_, i) => ({
            id: `018f0000-0000-7000-8000-${String(((input.page ?? 1) - 1) * 50 + i + 1).padStart(12, '0')}`,
            orgId: 'didiglobal',
            status: 'open',
            hireMode: 1,
            commitment: '实习',
            title: '合成岗位',
            locations: [],
          })),
        }),
      ),
  };
  return { page, request, run: () => collectDidiMoka(page as unknown as Page, request, {}) };
}

describe('Didi original browser lifecycle (SWT-014)', () => {
  it('同轮列表和两条详情只初始化一次，下一轮重新隔离且不重复扣详情额度', async () => {
    let requests = 0;
    const { page, request } = harness({
      maximumPages: 1,
      runRequest: (_signal, send) => {
        requests++;
        return send();
      },
    });
    const context = {
      newPage: vi.fn().mockResolvedValue(page),
      close: vi.fn().mockResolvedValue(undefined),
    };
    const browser = {
      newContext: vi.fn().mockResolvedValue(context),
      on: vi.fn(),
      isConnected: () => true,
      close: vi.fn(),
    };
    vi.spyOn(chromium, 'launch').mockResolvedValue(browser as unknown as Browser);
    const client = createSourcePageClient();
    const syncScope = new AsyncDisposableStack();
    try {
      const list = await client.collect?.({ ...request, syncScope });
      expect(list?.pages[0]?.records).toHaveLength(50);
      for (const record of list?.pages[0]?.records.slice(0, 2) ?? []) {
        page.evaluate.mockResolvedValueOnce({
          id: record.id,
          title: record.title,
          status: 'open',
          locations: [],
          orgId: 'didiglobal',
          hireMode: 1,
          commitment: '实习',
          jobDescription: '合成正文',
        });
        await client.collect?.({
          ...request,
          syncScope,
          responseShape: 'didi-moka-detail',
          listEndpointPath: '/api/outer/ats-apply/website/job',
          url: didiSites['didi.intern'].detail + String(record.id),
        });
      }
      expect(browser.newContext).toHaveBeenCalledOnce();
      expect(context.newPage).toHaveBeenCalledOnce();
      expect(page.goto).toHaveBeenCalledOnce();
      expect(page.waitForFunction).toHaveBeenCalledOnce();
      expect(page.evaluate).toHaveBeenCalledTimes(3);
      // 首导航和列表各一次，复用页面时详情各一次。
      expect(requests).toBe(4);
      expect(page.off.mock.calls).toEqual(page.on.mock.calls);
      expect(page.off).toHaveBeenCalledTimes(6);
      expect(context.close).not.toHaveBeenCalled();
      expect(page.close).not.toHaveBeenCalled();
      await syncScope.disposeAsync();
      expect(context.close).toHaveBeenCalledOnce();
      const next = new AsyncDisposableStack();
      page.goto.mockResolvedValueOnce({ status: () => 403 });
      await expect(client.collect?.({ ...request, syncScope: next })).rejects.toMatchObject({
        category: 'access_blocked',
      });
      await next.disposeAsync();
      expect(requests).toBe(5);
      expect(browser.newContext).toHaveBeenCalledTimes(2);
      expect(context.close).toHaveBeenCalledTimes(2);
    } finally {
      await syncScope.disposeAsync();
      await client.close();
    }
  });
  it.each([
    [405, 'temporary'],
    [403, 'access_blocked'],
    [429, 'rate_limited'],
    [503, 'temporary'],
  ])('HTTP %i 导航失败不等待脚本且分类为 %s', async (status, category) => {
    const h = harness();
    h.page.goto.mockResolvedValue({ status: () => status, headers: () => ({}) });
    await expect(h.run()).rejects.toMatchObject({ category });
    expect(h.page.waitForFunction).not.toHaveBeenCalled();
    expect(h.page.evaluate).not.toHaveBeenCalled();
    expect(h.page.close).toHaveBeenCalledOnce();
  });
  it('官网客户端包装了拒绝响应时仍保留访问受阻分类', async () => {
    const h = harness();
    h.page.evaluate.mockImplementationOnce(() => {
      const observe = h.page.on.mock.calls[0]?.[1] as (response: Partial<Response>) => void;
      observe({
        status: () => 403,
        url: () => 'https://app.mokahr.com' + h.request.listEndpointPath,
      });
      throw new Error('untrusted upstream response');
    });
    await expect(h.run()).rejects.toMatchObject({
      category: 'access_blocked',
      safeDiagnostic: 'Moka 招聘门户拒绝访问（HTTP 403）。',
    });
    expect(h.page.off.mock.calls).toEqual(h.page.on.mock.calls);
  });
  it('HTTP 200 验证页与正常页面脚本加载超时分别归类', async () => {
    const h = harness();
    const isVisible = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    Object.assign(h.page, { getByText: () => ({ first: () => ({ isVisible }) }) });
    h.page.goto.mockResolvedValue({ status: () => 200 });
    await expect(h.run()).rejects.toMatchObject({ category: 'access_blocked' });
    expect(h.page.waitForFunction).not.toHaveBeenCalled();
    h.page.waitForFunction.mockRejectedValue(
      Object.assign(new Error('timeout'), { name: 'TimeoutError' }),
    );
    await expect(h.run()).rejects.toMatchObject({ category: 'temporary' });
  });
  it('requests only first/last, whitelists public records and closes the page', async () => {
    const h = harness();
    const value = await h.run();
    expect(value.pages.map((p) => p.page)).toEqual([1, 3]);
    expect(value).toMatchObject({
      coverage: 'partial',
      diagnostics: { reason: 'sampled_pages', expectedCount: 101 },
    });
    expect(h.page.evaluate.mock.calls.map((args) => args[1] as unknown)).toEqual([
      { key: 'didi.intern', operation: 'list', page: 1, pageSize: 50 },
      { key: 'didi.intern', operation: 'list', page: 3, pageSize: 50 },
    ]);
    expect(h.page.close).toHaveBeenCalledOnce();
    expect((await harness({ maximumPages: 1 }).run()).pages).toHaveLength(1);
  });
  it('keeps a retryable navigation error and its original browser cause', async () => {
    const h = harness();
    const cause = new Error('page.goto: net::ERR_CONNECTION_CLOSED');
    h.page.goto.mockRejectedValue(cause);
    await expect(h.run()).rejects.toMatchObject({
      category: 'temporary',
      safeDiagnostic: 'Didi browser collection failed.',
      cause,
    });
    expect(h.page.close).toHaveBeenCalledOnce();
  });
  it('fails closed on runtime drift, errors, response size, abort and wrong identity', async () => {
    const missing = harness();
    const timeout = new Error('timeout');
    missing.page.waitForFunction.mockRejectedValue(timeout);
    await expect(missing.run()).rejects.toMatchObject({
      category: 'parse_changed',
      cause: timeout,
    });
    expect(missing.page.close).toHaveBeenCalledOnce();
    const failed = harness();
    const cause = new Error('upstream client failed');
    failed.page.evaluate.mockRejectedValue(cause);
    await expect(failed.run()).rejects.toMatchObject({
      safeDiagnostic: 'Didi official client call failed.',
      cause,
    });
    expect(failed.page.close).toHaveBeenCalledOnce();
    const large = harness({ maximumResponseBytes: 1 });
    await expect(large.run()).rejects.toMatchObject({ category: 'parse_changed' });
    expect(large.page.close).toHaveBeenCalledOnce();
    const aborted = harness({ signal: AbortSignal.abort() });
    await expect(aborted.run()).rejects.toMatchObject({ category: 'temporary' });
    expect(aborted.page.goto).not.toHaveBeenCalled();
    expect(aborted.page.close).toHaveBeenCalledOnce();
    const wrong = harness({ url: 'https://example.com' });
    await expect(wrong.run()).rejects.toMatchObject({ category: 'parse_changed' });
    expect(wrong.page.goto).not.toHaveBeenCalled();
  });
  assertExamples(['didi.intern', 'didi.campus', 'didi.campus.elite'] as const, resetExampleFixture)(
    '%s uses the fixed client and exact site parameters',
    async (key) => {
      const post = vi.fn().mockResolvedValue({});
      const factory = vi.fn().mockReturnValue({ post });
      const require = Object.assign(vi.fn().mockReturnValue({ default: factory }), {
        m: { '0wyxq0': () => undefined },
      });
      vi.stubGlobal('__jobhunterDidiRequire', require);
      vi.stubGlobal('webpackChunkmage_cli_jsonp', { push: vi.fn() });
      expect(didiMokaRuntimeReady()).toBe(true);
      await invokeDidiMoka({ key, operation: 'list', page: 3, pageSize: didiSites[key].pageSize });
      expect(require).toHaveBeenCalledWith('0wyxq0');
      expect(factory).toHaveBeenCalledWith('/api/outer/ats-apply/website/jobs/v2');
      expect(post).toHaveBeenLastCalledWith({
        orgId: 'didiglobal',
        siteId: didiSites[key].siteId,
        limit: 50,
        offset: 100,
        needStat: true,
        jobIdTopList: [],
        customFields: {},
        site: key === 'didi.intern' ? 'social' : 'campus',
        locale: 'zh-CN',
      });
      const id = '018f0000-0000-7000-8000-000000000777';
      await invokeDidiMoka({ key, operation: 'detail', id });
      expect(factory).toHaveBeenLastCalledWith('/api/outer/ats-apply/website/job');
      expect(post).toHaveBeenLastCalledWith({
        orgId: 'didiglobal',
        siteId: Number(didiSites[key].siteId),
        jobId: id,
        locale: 'zh-CN',
      });
      await expect(invokeDidiMoka({ key, operation: 'list', page: 0 })).rejects.toThrow();
      await expect(invokeDidiMoka({ key, operation: 'detail', id: 'wrong' })).rejects.toThrow();
    },
  );
  it('does not pretend an uninitialized webpack queue is a runtime', () => {
    vi.stubGlobal('webpackChunkmage_cli_jsonp', []);
    vi.stubGlobal('__jobhunterDidiRequire', undefined);
    expect(didiMokaRuntimeReady()).toBe(false);
  });
});
