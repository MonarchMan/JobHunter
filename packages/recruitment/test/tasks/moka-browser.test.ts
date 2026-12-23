import type { Page } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import type {
  SourcePageCollectionRequest,
  SourcePageCollection,
} from '@jobhunter/recruitment/source-contracts';
import { collectMokaJobs } from '../../src/sources/shared/moka/browser.js';
import { mokaEntry } from '../../src/sources/shared/moka/protocol.js';
import { mokaSemiconductorFixture as fixture } from '../fixtures/semiconductor.js';
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn().mockResolvedValue(undefined) }));
/** 同一页面的公开列表与详情合成响应，不加载真实浏览器。 */
function harness(): {
  page: Record<
    'goto' | 'url' | 'waitForFunction' | 'close' | 'isClosed' | 'evaluate',
    ReturnType<typeof vi.fn>
  >;
  request: SourcePageCollectionRequest;
  run: () => Promise<SourcePageCollection>;
} {
  const request: SourcePageCollectionRequest = {
    sourceKey: 'cambricon.intern',
    requestId: 'fixture',
    url: mokaEntry('cambricon.intern'),
    allowedHosts: ['app.mokahr.com'],
    signal: new AbortController().signal,
    timeoutMs: 1000,
    maximumPages: 2,
    maximumResponseBytes: 1024 * 1024,
    pageSize: 100,
    listEndpointPath: '/api/outer/ats-apply/website/jobs',
    responseShape: 'moka-public-jobs',
  };
  const page = {
    goto: vi.fn().mockResolvedValue(undefined),
    url: vi.fn().mockReturnValue(request.url),
    waitForFunction: vi.fn().mockResolvedValue({
      jsonValue: () => Promise.resolve('jobs/v2'),
      dispose: vi.fn(),
    }),
    close: vi.fn().mockResolvedValue(undefined),
    isClosed: vi.fn().mockReturnValue(false),
    evaluate: vi.fn().mockImplementation((_fn: unknown, input: { operation: string }) =>
      Promise.resolve(
        input.operation === 'list'
          ? {
              jobStats: { orgId: 'cambricon', total: 1 },
              jobs: [{ ...fixture, jobDescription: undefined }],
            }
          : fixture,
      ),
    ),
  };
  return { page, request, run: () => collectMokaJobs(page as unknown as Page, request) };
}
describe('semiconductor Moka anonymous browser lifecycle', () => {
  it.each([
    ['jobs', 100],
    ['jobs/v2', 50],
  ] as const)('按 %s 的容量读取下一页', async (endpoint, limit) => {
    const h = harness();
    h.page.waitForFunction.mockResolvedValue({
      jsonValue: () => Promise.resolve(endpoint),
      dispose: vi.fn(),
    });
    const jobs = Array.from({ length: limit }, (_, i) => ({
      ...fixture,
      id: `018f0000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    }));
    const jobStats = { orgId: 'cambricon', total: limit };
    h.page.evaluate.mockResolvedValueOnce({ jobs, jobStats }).mockResolvedValueOnce({
      jobs: [],
      jobStats,
    });
    const result = await h.run();
    expect(result.coverage).toBe('complete');
    expect(h.page.evaluate.mock.calls[1]?.[1]).toMatchObject({ endpoint, limit, page: 2 });
  });
  it.each([
    ['goto', 'page.goto: net::ERR_CONNECTION_CLOSED', 'temporary'],
    ['evaluate', 'Failed to fetch', 'temporary'],
    ['evaluate', 'Official Moka client changed.', 'parse_changed'],
  ] as const)('preserves the %s cause for %s', async (method, message, category) => {
    const h = harness();
    const cause = new Error(message);
    h.page[method].mockRejectedValue(cause);
    await expect(h.run()).rejects.toMatchObject({
      category,
      cause,
      message: 'Moka official browser collection failed.',
    });
    expect(h.page.close).toHaveBeenCalledOnce();
  });
  it('uses one official session for list and required detail, strips internal fields and closes it', async () => {
    const h = harness();
    const result = await h.run();
    expect(result).toMatchObject({
      coverage: 'complete',
      diagnostics: { absenceReliable: true, expectedCount: 1 },
    });
    expect(result.pages[0]?.records[0]).toMatchObject({
      category: 'internship',
    });
    expect(result.pages[0]?.records[0]?.description).toContain('开发芯片平台');
    expect(result.pages[0]?.records[0]).not.toHaveProperty('pipelineId');
    expect(
      h.page.evaluate.mock.calls.map((args) => (args[1] as { operation: string }).operation),
    ).toEqual(['list', 'detail']);
    expect(h.page.goto).toHaveBeenCalledOnce();
    expect(h.page.close).toHaveBeenCalledOnce();
  });
  it('rejects mismatched detail, missing bodies, foreign sites and runtime failures without leaking errors', async () => {
    const mismatch = harness();
    mismatch.page.evaluate
      .mockResolvedValueOnce({
        jobStats: { orgId: 'cambricon', total: 1 },
        jobs: [{ ...fixture, jobDescription: undefined }],
      })
      .mockResolvedValueOnce({ ...fixture, id: '018f0000-0000-4000-8000-000000009019' });
    await expect(mismatch.run()).rejects.toThrow('identity');
    expect(mismatch.page.close).toHaveBeenCalledOnce();
    const empty = harness();
    empty.page.evaluate.mockResolvedValue({
      jobStats: { orgId: 'cambricon', total: 1 },
      jobs: [{ ...fixture, jobDescription: undefined }],
    });
    await expect(empty.run()).rejects.toThrow();
    expect(empty.page.close).toHaveBeenCalledOnce();
    const foreign = harness();
    foreign.request = { ...foreign.request, url: 'https://other.example/' };
    await expect(collectMokaJobs(foreign.page as unknown as Page, foreign.request)).rejects.toThrow(
      'identity',
    );
    const failed = harness();
    failed.page.evaluate.mockRejectedValue(new Error('private upstream message'));
    await expect(failed.run()).rejects.toThrow('official browser collection failed');
    expect(failed.page.close).toHaveBeenCalledOnce();
  });
});
