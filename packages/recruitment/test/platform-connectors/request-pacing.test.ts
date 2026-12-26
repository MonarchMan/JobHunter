import { assertExamples } from '../../../../scripts/test/examples.js';
import { AsyncSemaphore } from '@jobhunter/common/tasks';
import { expect, it, vi } from 'vitest';
import { PlatformRequestPacer } from '../../src/platform/connectors/browser/request-pacing.js';
import {
  observePlatformMetrics,
  type PlatformMetric,
} from '../../src/platform/application/platform-metrics.js';
import {
  observePlatformRequests,
  recordPlatformRequest,
} from '../../src/platform/application/platform-requests.js';

/** 空操作使用与真实请求一致的发送许可，不访问外网。 */
function send(pacer: PlatformRequestPacer, signal = new AbortController().signal): Promise<void> {
  return pacer.run(signal, () => Promise.resolve());
}

it('任务异常结束后，原会话的迟到回调不能再写入请求统计', async () => {
  const sent = vi.fn();
  const late = Promise.withResolvers<undefined>();
  const failed = observePlatformRequests(sent, () => {
    recordPlatformRequest('list');
    void late.promise.then(() => {
      recordPlatformRequest('detail');
    });
    return Promise.reject(new Error('failed'));
  });
  await expect(failed).rejects.toThrow('failed');
  late.resolve(undefined);
  await late.promise;
  expect(sent.mock.calls).toEqual([['list']]);
});

it('默认零间隔无需推进时钟即可连续执行', async () => {
  const pacer = new PlatformRequestPacer(0, () => 0);
  await send(pacer);
  await send(pacer);
});

it('零间隔协议会话委托平台节流器时，排队和失败请求耗时各统计一次', async () => {
  let now = 10;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  const samples: PlatformMetric[] = [];
  const shared = new PlatformRequestPacer(0, Date.now, {
    run(_signal, operation) {
      now += 7;
      return operation();
    },
  });
  const protocol = new PlatformRequestPacer(0, Date.now, shared);
  const failure = new Error('request failed');
  try {
    const work = observePlatformMetrics(
      (sample) => samples.push(sample),
      () =>
        protocol.run(new AbortController().signal, () => {
          now += 19;
          return Promise.reject(failure);
        }),
    );
    await expect(work).rejects.toBe(failure);
    expect(samples).toEqual([
      { key: 'queueMs', elapsed: 7 },
      { key: 'networkMs', elapsed: 19 },
    ]);
  } finally {
    clock.mockRestore();
  }
});

it('在间隔和网络排队中取消仅统计各自等待，不累计请求耗时', async () => {
  let now = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  const samples: PlatformMetric[] = [];
  const network = new AsyncSemaphore(1);
  const pacer = new PlatformRequestPacer(60_000, () => 0, network);
  try {
    await send(pacer);
    await observePlatformMetrics(
      (sample) => samples.push(sample),
      async () => {
        const first = new AbortController();
        const waiting = send(pacer, first.signal);
        now += 23;
        first.abort();
        await expect(waiting).rejects.toBeDefined();
        // 1、制造全局许可耗尽，使用未消耗间隔的另一平台请求排队。
        await network.run(new AbortController().signal, async () => {
          const second = new AbortController();
          const queued = send(new PlatformRequestPacer(0, Date.now, network), second.signal);
          expect(network.queuedCount).toBe(1);
          now += 31;
          second.abort();
          await expect(queued).rejects.toBeDefined();
        });
      },
    );
    expect(samples).toEqual([
      { key: 'pacingMs', elapsed: 23 },
      { key: 'queueMs', elapsed: 31 },
    ]);
  } finally {
    clock.mockRestore();
  }
});

it('唯一网络名额可在平台间交错使用，等待间隔和取消均不占用名额', async () => {
  const network = new AsyncSemaphore(1);
  const first = new PlatformRequestPacer(60_000, Date.now, network);
  const other = new PlatformRequestPacer(5_000, Date.now, network);
  const abort = new AbortController();
  const action = vi.fn(() => Promise.resolve('sent'));
  const signal = abort.signal;
  await first.run(signal, action);
  const waiting = first.run(signal, action);
  try {
    await expect(other.run(signal, action)).resolves.toBe('sent');
    expect(action).toHaveBeenCalledTimes(2);
    expect(network.activeCount).toBe(0);
    expect(network.queuedCount).toBe(0);
  } finally {
    abort.abort();
    await expect(waiting).rejects.toBeDefined();
  }
});

it('请求期间遵守宿主上限，出错后其他平台继续取得名额', async () => {
  const network = new AsyncSemaphore(1);
  const first = new PlatformRequestPacer(0, Date.now, network);
  const other = new PlatformRequestPacer(0, Date.now, network);
  const hold = Promise.withResolvers<undefined>();
  const signal = new AbortController().signal;
  const active = first.run(signal, () => hold.promise);
  const action = vi.fn(() => Promise.resolve('sent'));
  const queued = other.run(signal, action);
  expect(network.activeCount).toBe(1);
  expect(network.queuedCount).toBe(1);
  expect(action).not.toHaveBeenCalled();
  hold.reject(new Error('response failed'));
  await expect(active).rejects.toThrow('response failed');
  await expect(queued).resolves.toBe('sent');
  expect(network.activeCount).toBe(0);
});

it('等候网络名额时取消不会让下一次真实发送多等一轮间隔', async () => {
  const network = new AsyncSemaphore(1);
  const pacer = new PlatformRequestPacer(60_000, Date.now, network);
  const hold = Promise.withResolvers<undefined>();
  const active = network.run(new AbortController().signal, () => hold.promise);
  const abort = new AbortController();
  const queued = send(pacer, abort.signal);
  expect(network.queuedCount).toBe(1);
  abort.abort();
  await expect(queued).rejects.toBeDefined();
  hold.resolve(undefined);
  await active;
  await send(pacer, AbortSignal.timeout(1_000));
  expect(network.activeCount).toBe(0);
});

it('同会话连续请求受限，不同会话互不阻塞', async () => {
  const one = new PlatformRequestPacer(50),
    two = new PlatformRequestPacer(50);
  await send(one);
  const start = Date.now();
  let finished = false;
  const next = send(one).then(() => {
    finished = true;
  });
  await send(two);
  expect(finished).toBe(false);
  await next;
  expect(Date.now() - start).toBeGreaterThanOrEqual(50);
});

it('取消等待立即失败，不消耗新配额', async () => {
  const pacer = new PlatformRequestPacer(50);
  await send(pacer);
  const abort = new AbortController();
  const pending = send(pacer, abort.signal);
  abort.abort();
  await expect(pending).rejects.toBeDefined();
  await send(pacer);
});

it('同时等待的请求在唤醒后重新检查，不穿透间隔', async () => {
  const pacer = new PlatformRequestPacer(30),
    starts: number[] = [];
  await send(pacer);
  await Promise.all(
    [1, 2].map(async () => {
      await send(pacer);
      starts.push(Date.now());
    }),
  );
  expect((starts[1] ?? 0) - (starts[0] ?? 0)).toBeGreaterThanOrEqual(30);
  await expect(send(pacer, AbortSignal.abort())).rejects.toBeDefined();
});

assertExamples([-1, 1.5, 60001, NaN, Infinity])('拒绝非法间隔 %s', (value) => {
  expect(() => new PlatformRequestPacer(value)).toThrow();
});
