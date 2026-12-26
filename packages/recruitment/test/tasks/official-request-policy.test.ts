import { AsyncSemaphore } from '@jobhunter/common/tasks';
import { expect, it, vi } from 'vitest';
import { limitSourcePage, officialRequestPolicy } from '../../src/tasks/official-request-policy.js';
import { runBrowserRequest } from '../../src/sources/shared/browser/collector.js';

it('零间隔保留突发额度，正值不放宽官网原有的速率限制', () => {
  const policy = { requestsPerMinute: 6, burst: 3 };
  expect(officialRequestPolicy(policy, 0)).toEqual({ requestsPerMinute: 6, burst: 3 });
  expect(officialRequestPolicy(policy, 5000)).toEqual({ ...policy, minimumIntervalMs: 10000 });
});

it('变更独立间隔共用原来源预算，已有请求保留提交时的间隔', async () => {
  vi.useFakeTimers();
  try {
    const semaphore = new AsyncSemaphore(1);
    const policy = { requestsPerMinute: 60, burst: 3 };
    const signal = new AbortController().signal;
    const send = (ms: number): Promise<number> =>
      semaphore.run(signal, () => Promise.resolve(Date.now()), {
        key: 'same',
        ...officialRequestPolicy(policy, ms),
      });
    const first = await send(0);
    const old = send(6000);
    const next = send(2500);
    await vi.advanceTimersByTimeAsync(8500);
    expect((await old) - first).toBe(6000);
    expect((await next) - first).toBe(8500);
  } finally {
    vi.useRealTimers();
  }
});

it('同渠道 HTTP 与浏览器翻页共享间隔，其他渠道可独立请求', async () => {
  vi.useFakeTimers();
  try {
    const semaphore = new AsyncSemaphore(1);
    const policy = officialRequestPolicy({ requestsPerMinute: 60, burst: 3 }, 30000);
    const signal = new AbortController().signal;
    const sent: string[] = [];
    await semaphore.run(signal, () => Promise.resolve(sent.push('http')), { key: 'a', ...policy });
    const client = limitSourcePage(
      {
        snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
        collect: async (request) => {
          expect(request.minimumRequestIntervalMs).toBe(30000);
          await runBrowserRequest(request, signal, () => Promise.resolve(sent.push('page')));
          return { coverage: 'complete', pages: [] };
        },
      },
      semaphore,
      () => policy,
      [],
      30000,
    );
    const page = client.collect?.({
      sourceKey: 'portal',
      rateLimitKey: 'a',
      requestId: 'test',
      url: 'https://example.com/',
      allowedHosts: ['example.com'],
      signal,
      maximumPages: 1,
      maximumResponseBytes: 1024,
      timeoutMs: 1000,
      listEndpointPath: '/jobs',
      responseShape: 'ats-job-posts',
    });
    expect(semaphore.activeCount).toBe(0);
    await semaphore.run(signal, () => Promise.resolve(sent.push('other')), { key: 'b', ...policy });
    await vi.advanceTimersByTimeAsync(29999);
    expect(sent).toEqual(['http', 'other']);
    await vi.advanceTimersByTimeAsync(1);
    await page;
    expect(sent).toEqual(['http', 'other', 'page']);
  } finally {
    vi.useRealTimers();
  }
});
