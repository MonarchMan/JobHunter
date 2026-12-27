import { SourceError, type SourcePageClient } from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it, vi } from 'vitest';
import { BrowserPool, createPooledSourcePageClient } from '../../src/sources/index.js';
import type {
  BrowserPoolOptions,
  BrowserPoolRequest,
} from '../../src/sources/shared/browser/browser-pool.js';

/** 每个会话返回独立编号，可在创建或回收首个会话时注入错误。 */
function poolFixture(
  options: BrowserPoolOptions = {},
  fail?: 'create' | 'close',
): {
  pool: BrowserPool<number>;
  create: () => Promise<unknown>;
  close: (id: number) => Promise<void>;
  run: (overrides?: Partial<BrowserPoolRequest<number, number>>) => Promise<number>;
} {
  const close = vi.fn((id: number) =>
    id === 1 && fail === 'close' ? Promise.reject(Error('cleanup failed')) : Promise.resolve(),
  );
  let count = 0;
  const create = vi.fn(() => {
    const page = ++count;
    if (page === 1 && fail === 'create') return Promise.reject(Error('browser unavailable'));
    return Promise.resolve({ page, close: () => close(page) });
  });
  const pool = new BrowserPool<number>(
    { create },
    { maxConcurrency: 1, defaultTimeoutMs: 1_000, ...options },
  );
  let request = 0;
  const run = (overrides: Partial<BrowserPoolRequest<number, number>> = {}): Promise<number> =>
    pool.execute({
      sourceKey: 'demo',
      requestId: 'req-' + String(++request),
      signal: new AbortController().signal,
      execute: (page) => Promise.resolve(page),
      ...overrides,
    });
  return { pool, create, close, run };
}

describe('BrowserPool', () => {
  it('并发不超过两个隔离会话，结束后全部释放', async () => {
    const { pool, create, run, close } = poolFixture({ maxConcurrency: 2 });
    const gate = Promise.withResolvers<undefined>();
    const requests = Array.from({ length: 4 }, () =>
      run({
        execute: async (page) => {
          await gate.promise;
          return page;
        },
      }),
    );
    expect(pool.activeCount).toBe(2);
    expect(pool.queuedCount).toBe(2);
    gate.resolve(undefined);
    await expect(Promise.all(requests)).resolves.toEqual([1, 2, 3, 4]);
    expect(create).toHaveBeenCalledTimes(4);
    expect(close).toHaveBeenCalledTimes(4);
    expect(pool.activeCount).toBe(0);
  });

  it('队列内取消不创建新会话', async () => {
    const { pool, create, run } = poolFixture();
    const first = Promise.withResolvers<number>();
    const running = run({ execute: () => first.promise });
    const controller = new AbortController();
    const queued = run({ signal: controller.signal });
    controller.abort();
    await expect(queued).rejects.toMatchObject({ category: 'temporary' });
    expect(pool.queuedCount).toBe(0);
    expect(create).toHaveBeenCalledTimes(1);
    first.resolve(1);
    await expect(running).resolves.toBe(1);
  });

  it('超时取消后释放会话', async () => {
    const { pool, run, close } = poolFixture({ defaultTimeoutMs: 20 });
    const timeout = run({
      execute: (_page, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => {
              reject(new Error('aborted'));
            },
            { once: true },
          );
        }),
    });
    await expect(timeout).rejects.toMatchObject({ category: 'temporary' });
    expect(close).toHaveBeenCalledTimes(1);
    expect(pool.activeCount).toBe(0);
  });

  it.each(['create', 'close'] as const)('%s 失败后释放槽位并恢复队列', async (stage) => {
    const { pool, run, close } = poolFixture({}, stage);
    const failed = run();
    const recovered = run();
    await expect(failed).rejects.toMatchObject({ category: 'temporary' });
    await expect(recovered).resolves.toBe(2);
    expect(close).toHaveBeenCalledTimes(stage === 'create' ? 1 : 2);
    expect(pool.activeCount).toBe(0);
    expect(pool.queuedCount).toBe(0);
  });

  it('访问受阻仅熔断当前来源，冷却后可恢复', async () => {
    let now = 0;
    const { create, run } = poolFixture({ failureThreshold: 2, cooldownMs: 100, now: () => now });
    const fail = (): Promise<number> =>
      run({ execute: () => Promise.reject(new SourceError('access_blocked', 'challenge page')) });
    for (const category of ['access_blocked', 'access_blocked', 'temporary'])
      await expect(fail()).rejects.toMatchObject({ category });
    expect(create).toHaveBeenCalledTimes(2);
    await expect(run({ sourceKey: 'other' })).resolves.toBe(3);
    now = 101;
    await expect(run()).resolves.toBe(4);
  });

  it('通过页面池读取来源快照', async () => {
    const url = 'https://jobs.example.test/positions';
    const sample = { url, html: '<main>fixture</main>', capturedAt: 1 };
    const page: SourcePageClient = { snapshot: () => Promise.resolve(sample) };
    const pool = new BrowserPool({
      create: () => Promise.resolve({ page, close: () => Promise.resolve() }),
    });
    const pageClient = createPooledSourcePageClient(pool);
    await expect(
      pageClient.snapshot({
        sourceKey: 'demo',
        requestId: 'snapshot',
        url: 'https://jobs.example.test/positions',
        allowedHosts: ['jobs.example.test'],
        signal: new AbortController().signal,
        timeoutMs: 100,
        maximumResponseBytes: 10_000,
      }),
    ).resolves.toEqual(sample);
  });
});
