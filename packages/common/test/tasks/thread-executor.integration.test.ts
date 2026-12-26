import { assertExamples } from '../../../../scripts/test/examples.js';
import { utcInstant } from '@jobhunter/common/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import {
  ThreadTaskExecutor,
  threadPoolOptionsSchema,
} from '../../src/tasks/execution/thread-executor.js';
import { AsyncSemaphore } from '../../src/tasks/concurrency/async-semaphore.js';
import type { TaskRecord, TaskHandlerContext } from '../../src/tasks/contracts/model.js';
import { isSqliteUnavailableError } from '../../src/persistence/busy-error.js';

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Expected available capacity');
  return value;
}
const pools: ThreadTaskExecutor[] = [];
/** 释放每个合成样本独立使用的夹具状态。 */
async function resetExampleFixture(): Promise<void> {
  await Promise.all(pools.splice(0).map((pool) => pool.close()));
}
afterEach(resetExampleFixture);

/** 合成线程不访问数据库、浏览器或模型，保留真实消息与退出语义。 */
function createPool(
  options: ConstructorParameters<typeof ThreadTaskExecutor>[2] = {},
  code?: string,
  network = new AsyncSemaphore(1),
): ThreadTaskExecutor {
  const pool = new ThreadTaskExecutor(
    () =>
      new Worker(
        code ??
          `
    const {parentPort:p,threadId}=require('node:worker_threads');
    const timers=new Map();
    p.on('message',m=>{
      if(m.kind==='execute') timers.set(m.id,setTimeout(()=>{p.postMessage({kind:'result',id:m.id,value:threadId});timers.delete(m.id)},m.task.payload.delay||10));
      if(m.kind==='abort'){clearTimeout(timers.get(m.id));timers.delete(m.id);p.postMessage({kind:'error',id:m.id,category:'cancelled',summary:'cancelled',retryable:false,retryAfterAt:null})}
      if(m.kind==='shutdown'){for(const t of timers.values())clearTimeout(t);p.close()}
    });p.postMessage({kind:'ready'});
  `,
        { eval: true },
      ),
    network,
    { scaleUpCooldownMs: 0, idleTimeoutMs: 150, shutdownGraceMs: 100, ...options },
  );
  pools.push(pool);
  return pool;
}

function task(milliseconds = 10): TaskRecord {
  return {
    id: randomUUID(),
    taskType: 'test',
    leaseOwner: randomUUID(),
    status: 'running',
    attemptCount: 1,
    payload: { delay: milliseconds },
  } as unknown as TaskRecord;
}
function context(signal = new AbortController().signal): TaskHandlerContext {
  return {
    signal,
    clock: { now: () => utcInstant(Date.now()) },
    services: {},
    logger: {
      info() {
        /* fixture */
      },
      warn() {
        /* fixture */
      },
      error() {
        /* fixture */
      },
    },
  };
}
async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('condition timed out');
    await delay(10);
  }
}

describe('bounded task thread pool', () => {
  assertExamples(
    [
      'SQLITE_BUSY_SNAPSHOT',
      'SQLITE_LOCKED_SHAREDCACHE',
      'maintenance',
      'SQLITE_CONSTRAINT_UNIQUE',
    ],
    resetExampleFixture,
  )(
    'preserves storage failure classification across real threads without sending SQL: %s',
    async (code) => {
      const entry = new URL('../fixtures/task-executor.ts', import.meta.url).href;
      const pool = new ThreadTaskExecutor(
        () =>
          new Worker(
            `require('tsx/esm/api').tsImport(${JSON.stringify(entry)}, require('node:url').pathToFileURL(process.cwd()+'/').href)`,
            { eval: true, execArgv: ['--conditions=development'] },
          ),
        new AsyncSemaphore(1),
      );
      pools.push(pool);
      await pool.initialize();
      const reservation = required(pool.reserve('fixture.storage-error'));
      let failure: unknown;
      try {
        await reservation.execute(
          { ...task(), taskType: 'fixture.storage-error', payload: { code } },
          context(),
        );
      } catch (error) {
        failure = error;
      } finally {
        reservation.release();
      }
      if (!(failure instanceof Error)) throw new Error('Expected a task execution error');
      expect(failure.message).toBe('Sync pipeline failed.');
      expect(failure.cause).toBeInstanceOf(Error);
      expect(isSqliteUnavailableError(failure)).toBe(code !== 'SQLITE_CONSTRAINT_UNIQUE');
      expect(String(failure.cause)).not.toContain('private SQL text');
    },
  );

  it('shares global network permits and source tokens across real application threads', async () => {
    const network = new AsyncSemaphore(1);
    const entry = new URL('../fixtures/task-executor.ts', import.meta.url).href;
    const pool = new ThreadTaskExecutor(
      () =>
        new Worker(
          `require('tsx/esm/api').tsImport(${JSON.stringify(entry)}, require('node:url').pathToFileURL(process.cwd()+'/').href)`,
          { eval: true, execArgv: ['--conditions=development'] },
        ),
      network,
      { minThreads: 2, maxThreads: 2, maxTasksPerThread: 1, scaleUpCooldownMs: 0 },
    );
    pools.push(pool);
    await pool.initialize();
    const one = required(pool.reserve('fixture.throttle'));
    const two = required(pool.reserve('fixture.throttle'));
    const results = (await Promise.all([
      one.execute({ ...task(), taskType: 'fixture.throttle' }, context()),
      two.execute({ ...task(), taskType: 'fixture.throttle' }, context()),
    ])) as { threadId: number; pid: number; started: number; finished: number }[];
    one.release();
    two.release();
    results.sort((a, b) => a.started - b.started);
    expect(required(results[0]).pid).toBe(process.pid);
    expect(required(results[0]).threadId).not.toBe(required(results[1]).threadId);
    expect(required(results[1]).started).toBeGreaterThanOrEqual(required(results[0]).finished);
    expect(required(results[1]).started - required(results[0]).started).toBeGreaterThanOrEqual(80);
    expect(network.activeCount).toBe(0);
    expect(network.queuedCount).toBe(0);
  });
  it('validates bounds and supports a fixed pool', () => {
    expect(() => threadPoolOptionsSchema.parse({ minThreads: 3, maxThreads: 2 })).toThrow();
    expect(threadPoolOptionsSchema.parse({ minThreads: 2, maxThreads: 2 }).maxThreads).toBe(2);
  });
  it('reserves capacity before execution and releases idempotently', async () => {
    const pool = createPool({ maxThreads: 1, maxTasksPerThread: 2, maxActiveTasks: 2 });
    expect(pool.reserve('test')).toBeUndefined();
    await until(() => !!pool.threadCount);
    await pool.initialize();
    const first = required(pool.reserve('test'));
    const second = required(pool.reserve('test'));
    expect(pool.reserve('test')).toBeUndefined();
    const result = await Promise.all([
      first.execute(task(), context()),
      second.execute(task(), context()),
    ]);
    expect(result[0]).toBe(result[1]);
    first.release();
    first.release();
    second.release();
    expect(pool.activeCount).toBe(0);
  });
  it('共享偏好优先复用同组线程，满载时只允许新会话分流', async () => {
    const pool = createPool({ minThreads: 2, maxThreads: 2, maxTasksPerThread: 2 });
    await pool.initialize();
    // 1、两个独立会话即使第二个线程空闲，也优先复用已有资源。
    const first = required(pool.reserve('test', 'a', 'resource'));
    const firstWork = first.execute(task(), context());
    const second = required(pool.reserve('test', 'b', 'resource'));
    const secondWork = second.execute(task(), context());
    expect(pool.reserve('test', 'a', 'resource')).toBeUndefined();
    // 2、满载后第三个会话分流，原线程恢复可用也不能迁移已有会话。
    const third = required(pool.reserve('test', 'c', 'resource'));
    const [a, b, c] = await Promise.all([firstWork, secondWork, third.execute(task(), context())]);
    expect(b).toBe(a);
    expect(c).not.toBe(a);
    first.release();
    second.release();
    const pinned = required(pool.reserve('test', 'c', 'resource'));
    expect(await pinned.execute(task(), context())).toBe(c);
    pinned.release();
    third.release();
    // 3、只释放部分会话不影响剩余组员。重建 c 时应继续复用 b。
    pool.releaseAffinity('a');
    pool.releaseAffinity('c');
    expect(pool.metrics().sessionPins).toBe(1);
    const reconnected = required(pool.reserve('test', 'c', 'resource'));
    expect(await reconnected.execute(task(), context())).toBe(b);
    reconnected.release();
    pool.releaseAffinity('b');
    pool.releaseAffinity('c');
    // 4、最后一个组员离开后，按普通负载分配，不保留历史偏好。
    const ordinary = required(pool.reserve('test'));
    const fresh = required(pool.reserve('test', 'new', 'resource'));
    expect(await ordinary.execute(task(), context())).toBe(a);
    expect(await fresh.execute(task(), context())).toBe(c);
    ordinary.release();
    fresh.release();
    pool.releaseAffinity('new');
    expect(pool.metrics()).toMatchObject({ sessionPins: 0, taskActive: 0 });
  });
  it('单来源等待令牌时，其他来源仍可使用第二个线程的四个名额', async () => {
    const network = new AsyncSemaphore(10);
    const pool = createPool({ maxThreads: 2, maxTasksPerThread: 4 }, undefined, network);
    await pool.initialize();
    const slots = Array.from({ length: 4 }, () => required(pool.reserve('test')));
    const controller = new AbortController();
    const source = { key: 'limited', requestsPerMinute: 1, burst: 1 };
    // 1、用尽来源令牌，第二次请求需等待，期间全局许可仍空闲。
    await network.run(controller.signal, () => Promise.resolve(), source);
    const send = vi.fn(() => Promise.resolve());
    const waiting = network.run(controller.signal, send, source);
    try {
      expect(network.activeCount).toBe(0);
      expect(pool.reserve('test')).toBeUndefined();
      expect(pool.threadCount).toBe(2);
      await until(() => pool.metrics().threadStarting === 0);
      // 2、扩容只增加任务名额，受限请求仍须等待原来源的令牌。
      for (let i = 0; i < 4; i++) slots.push(required(pool.reserve('test')));
      expect(pool.activeCount).toBe(8);
      expect(send).not.toHaveBeenCalled();
    } finally {
      controller.abort();
      for (const slot of slots) slot.release();
      await expect(waiting).rejects.toThrow('cancelled');
    }
  });
  it('全局网络许可用尽时暂停扩容，释放后再次预留可触发扩容', async () => {
    const network = new AsyncSemaphore(1);
    const pool = createPool({ maxThreads: 2, maxTasksPerThread: 1 }, undefined, network);
    await pool.initialize();
    const first = required(pool.reserve('test'));
    try {
      await network.run(new AbortController().signal, () => {
        expect(pool.reserve('test')).toBeUndefined();
        expect(pool.threadCount).toBe(1);
        return Promise.resolve();
      });
      expect(pool.reserve('test')).toBeUndefined();
      expect(pool.threadCount).toBe(2);
      await until(() => pool.metrics().threadStarting === 0);
    } finally {
      first.release();
    }
  });
  it('expands at capacity and drains only unpinned idle threads', async () => {
    const pool = createPool({ maxTasksPerThread: 1, maxActiveTasks: 2, maxThreads: 2 });
    await pool.initialize();
    const first = required(pool.reserve('test', 'session'));
    const work = first.execute(task(200), context());
    expect(pool.reserve('test')).toBeUndefined();
    await until(() => pool.threadCount === 2);
    let second = pool.reserve('test');
    while (!second) {
      await delay(10);
      second = pool.reserve('test');
    }
    const otherId = await second.execute(task(), context());
    second.release();
    const firstId = await work;
    first.release();
    expect(otherId).not.toBe(firstId);
    await until(() => pool.threadCount === 1);
    const same = required(pool.reserve('test', 'session'));
    expect(await same.execute(task(), context())).toBe(firstId);
    same.release();
    pool.releaseAffinity('session');
  });
  it('cancels work and closes without leaving workers', async () => {
    const pool = createPool();
    await pool.initialize();
    const controller = new AbortController();
    const reserved = required(pool.reserve('test'));
    const work = reserved.execute(task(10_000), context(controller.signal));
    controller.abort();
    await expect(work).rejects.toThrow();
    reserved.release();
    await Promise.all([pool.close(), pool.close()]);
    expect(pool.threadCount).toBe(0);
  });
  it('terminates an unresponsive worker before rejecting execution', async () => {
    const pool = createPool(
      {},
      `const {parentPort:p}=require('node:worker_threads');p.on('message',m=>{if(m.kind==='execute')while(true){}});p.postMessage({kind:'ready'});`,
    );
    await pool.initialize();
    const controller = new AbortController();
    const reserved = required(pool.reserve('test'));
    const work = reserved.execute(task(), context(controller.signal));
    controller.abort();
    await expect(work).rejects.toMatchObject({
      category: 'network_temporary',
      message: 'Task worker exited.',
      cause: { message: 'Task worker cancellation timed out.' },
    });
    reserved.release();
    expect(pool.threadCount).toBe(0);
  });
  it('keeps an unexpected exit code in the internal cause only', async () => {
    const pool = createPool(
      {},
      `const {parentPort:p}=require('node:worker_threads');p.on('message',m=>{if(m.kind==='execute')process.exit(7)});p.postMessage({kind:'ready'});`,
    );
    await pool.initialize();
    const pinned = required(pool.reserve('test', 'session', 'resource'));
    await expect(pinned.execute(task(), context())).rejects.toMatchObject({
      category: 'network_temporary',
      message: 'Task worker exited.',
      cause: { message: 'Task worker exit code: 7' },
    });
    pinned.release();
    expect(pool.metrics().sessionPins).toBe(0);
  });
  it('fails initialization when a worker never becomes ready', async () => {
    const pool = createPool(
      { startupTimeoutMs: 100 },
      `require('node:worker_threads').parentPort.on('message',()=>{});`,
    );
    await expect(pool.initialize()).rejects.toThrow('startup timed out');
  });
});
