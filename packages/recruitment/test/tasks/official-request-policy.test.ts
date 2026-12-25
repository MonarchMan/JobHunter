import { AsyncSemaphore } from '@jobhunter/common/tasks';
import { expect, it, vi } from 'vitest';
import { officialRequestPolicy } from '../../src/tasks/official-request-policy.js';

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
    const semaphore = new AsyncSemaphore(2);
    const policy = officialRequestPolicy({ requestsPerMinute: 60, burst: 3 }, 30000);
    const signal = new AbortController().signal;
    const sent: string[] = [];
    await semaphore.run(signal, () => Promise.resolve(sent.push('http')), { key: 'a', ...policy });
    const page = semaphore.beforeSourceRequest('a', policy, signal).then(() => sent.push('page'));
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
