import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { createTemporaryDataRoot, SeededRandom } from '@jobhunter/common/testing';
import {
  HandlerRegistry,
  RetryPolicy,
  ScheduleService,
  TaskExecutionError,
  TaskService,
  WorkerEngine,
  voidTaskOutputSchema,
  type TaskExecutionPort,
  type TaskHandlerContext,
  type WorkerEngineOptions,
} from '@jobhunter/common/tasks';

/** 用真实持久队列测试调度；执行端口仅替代线程传输，不访问外部网络。 */
async function fixture(
  registry: HandlerRegistry,
  options: Partial<WorkerEngineOptions> = {},
  executor?: TaskExecutionPort,
): Promise<{
  tasks: TaskService;
  queue: SqliteTaskRepository;
  engine: WorkerEngine;
  close(): Promise<void>;
}> {
  const root = await createTemporaryDataRoot('jobhunter-logical-queues-');
  const database = openSqliteDatabase({ dataRoot: root.path });
  const queue = new SqliteTaskRepository(database.client);
  const clock = { now: () => utcInstant(1_000) };
  const dependencies = { queue, clock, ids: new SystemIdGenerator() };
  const engine = new WorkerEngine({
    queue,
    registry,
    clock,
    scheduleService: new ScheduleService(dependencies, registry),
    retryPolicy: new RetryPolicy(new SeededRandom(42), { baseDelayMs: 100, jitterRatio: 0 }),
    ...(executor ? { executor } : {}),
    options: {
      workerId: 'queue-test',
      periodicEnabled: false,
      emptyPollMinimumMs: 5,
      emptyPollMaximumMs: 20,
      heartbeatIntervalMs: 10,
      schedulerPollMs: 20,
      shutdownGraceMs: 100,
      ...options,
    },
  });
  return {
    queue,
    engine,
    tasks: new TaskService(dependencies, registry, engine),
    async close(): Promise<void> {
      await engine.shutdown();
      database.close();
      await root.cleanup();
    },
  };
}

/** 合成类型保留独立会话归属，由调用者控制何时完成或失败。 */
function register(
  registry: HandlerRegistry,
  taskType: string,
  execute: (context: TaskHandlerContext) => Promise<void>,
  queueKey?: string,
  defaultQueueConcurrency?: number,
): void {
  registry.register({
    taskType,
    ...(queueKey ? { queueKey } : {}),
    ...(defaultQueueConcurrency !== undefined ? { defaultQueueConcurrency } : {}),
    executionAffinity: `session:${taskType}`,
    executionAffinityGroup: 'shared-resource',
    payloadSchema: z.object({}).strict(),
    outputSchema: voidTaskOutputSchema,
    defaultMaxAttempts: 3,
    leaseDurationMs: 1_000,
    execute,
  });
}

/** 每条输入使用独立幂等键，让多任务确实竞争调度额度而不是被入队去重。 */
function enqueue(tasks: TaskService, taskType: string): ReturnType<TaskService['enqueue']> {
  return tasks.enqueue({ taskType, payload: {}, idempotencyKey: randomUUID() });
}

for (const pooled of [false, true]) {
  it(`${pooled ? '线程池' : '内联'}共享队列串行、组内公平，其他组仍可执行`, async () => {
    const registry = new HandlerRegistry();
    const release = Promise.withResolvers<undefined>();
    const started: string[] = [];
    const reservations: string[] = [];
    let active = 0;
    let maximum = 0;
    register(
      registry,
      'a',
      async () => {
        started.push('a');
        maximum = Math.max(maximum, ++active);
        try {
          await release.promise;
        } finally {
          active--;
        }
      },
      'shared',
    );
    register(
      registry,
      'b',
      () => {
        started.push('b');
        maximum = Math.max(maximum, ++active);
        active--;
        return Promise.resolve();
      },
      'shared',
    );
    register(registry, 'outside', () => {
      started.push('outside');
      return Promise.resolve();
    });
    register(registry, 'idle', () => Promise.resolve());
    const executor: TaskExecutionPort = {
      execute: (task, context) => registry.execute(task.taskType, context, task.payload),
      reserve: (type, affinity, group) => {
        reservations.push(`${type}/${affinity ?? ''}/${group ?? ''}`);
        return {
          execute: (task, context) => registry.execute(task.taskType, context, task.payload),
          release() {
            /* 合成端口没有外部资源。 */
          },
        };
      },
    };
    const f = await fixture(registry, {}, pooled ? executor : undefined);
    let running: Promise<void> | undefined;
    try {
      enqueue(f.tasks, 'a');
      enqueue(f.tasks, 'a');
      enqueue(f.tasks, 'b');
      enqueue(f.tasks, 'outside');
      running = f.engine.run();
      await expect.poll(() => started, { interval: 10 }).toEqual(['a', 'outside']);
      expect(f.queue.summary(utcInstant(1_000))).toMatchObject({ running: 1, pending: 2 });
      // 正在运行的共享组不能通过直接指定类型绕过额度。
      expect(await f.engine.runOnce('b')).toBe(false);
      release.resolve(undefined);
      await expect.poll(() => f.queue.count({ statuses: ['succeeded'] })).toBe(4);
      expect(started.filter((type) => type !== 'outside')).toEqual(['a', 'b', 'a']);
      expect(maximum).toBe(1);
      if (pooled) {
        // 空队列和已取完的类型不再触发线程预留或扩容。
        expect(reservations).toHaveLength(4);
        expect(reservations).toContain('a/session:a/shared-resource');
        expect(reservations).toContain('b/session:b/shared-resource');
      }
    } finally {
      release.resolve(undefined);
      await f.close();
      await running;
    }
  });
}

describe('共享队列额度与释放', () => {
  it('拒绝无效或冲突的组默认额度，不受注册顺序影响', () => {
    const registry = new HandlerRegistry();
    const execute = (): Promise<void> => Promise.resolve();
    for (const n of [0, 1.5, 33]) {
      expect(() => {
        register(registry, 'a', execute, 'shared', n);
      }).toThrow(/default/i);
    }
    expect(() => {
      register(registry, 'a', execute, undefined, 2);
    }).toThrow(/default/i);
    register(registry, 'a', execute, 'shared', 4);
    expect(() => {
      register(registry, 'b', execute, 'shared', 1);
    }).toThrow(/conflicting/i);
    expect(registry.defaultQueueConcurrency('shared')).toBe(4);
    expect(registry.has('b')).toBe(false);
  });

  it.each([undefined, 1, 2])('跨类型并行且同类型互斥，配置 %s 优先', async (limit) => {
    const registry = new HandlerRegistry();
    const hold = Promise.withResolvers<undefined>();
    const types = ['a', 'b', 'c', 'd'];
    for (const type of types) register(registry, type, () => hold.promise, 'shared', 4);
    const f = await fixture(registry, limit ? { taskQueueConcurrency: { shared: limit } } : {});
    const running: Promise<boolean>[] = [];
    try {
      // 组仍有空位时也只能有一个 a。先单独验证类型额度，再验证共享上限。
      enqueue(f.tasks, 'a');
      running.push(f.engine.runOnce('a'));
      enqueue(f.tasks, 'a');
      await expect(f.engine.runOnce('a')).resolves.toBe(false);
      for (const type of types.slice(1)) {
        enqueue(f.tasks, type);
        running.push(f.engine.runOnce(type));
      }
      const maximum = limit ?? 4;
      expect(f.queue.count({ statuses: ['running'] })).toBe(maximum);
      hold.resolve(undefined);
      expect((await Promise.all(running)).filter(Boolean)).toHaveLength(maximum);
      expect(await f.engine.runOnce('a')).toBe(true);
    } finally {
      hold.resolve(undefined);
      await Promise.allSettled(running);
      await f.close();
    }
  });

  it('队列总额度和成员类型额度同时生效，取消后名额可复用', async () => {
    const registry = new HandlerRegistry();
    const release = Promise.withResolvers<undefined>();
    for (const type of ['a', 'b'])
      register(
        registry,
        type,
        async () => {
          await release.promise;
        },
        'shared',
      );
    const f = await fixture(registry, {
      taskQueueConcurrency: { shared: 2 },
      taskTypeConcurrency: { a: 1, b: 2 },
    });
    const executions: Promise<boolean>[] = [];
    try {
      const a = enqueue(f.tasks, 'a').task;
      // 先领取要取消的任务，避免同一毫秒入队的两条任务按随机 ID 决定先后。
      executions.push(f.engine.runOnce('a'));
      enqueue(f.tasks, 'a');
      enqueue(f.tasks, 'b');
      enqueue(f.tasks, 'b');
      expect(await f.engine.runOnce('a')).toBe(false);
      executions.push(f.engine.runOnce('b'));
      expect(await f.engine.runOnce('b')).toBe(false);
      expect(f.queue.count({ statuses: ['running'] })).toBe(2);
      f.tasks.cancel(a.id);
      release.resolve(undefined);
      await Promise.all(executions);
      expect(f.tasks.get(a.id)?.status).toBe('cancelled');
      expect(await f.engine.runOnce('b')).toBe(true);
      expect(await f.engine.runOnce('a')).toBe(true);
    } finally {
      release.resolve(undefined);
      await Promise.allSettled(executions);
      await f.close();
    }
  });

  it('退避重试、永久失败均释放共享名额，保留原类型重试策略', async () => {
    const registry = new HandlerRegistry();
    register(
      registry,
      'temporary',
      () => Promise.reject(new TaskExecutionError('network_temporary', 'temporary')),
      'shared',
    );
    register(
      registry,
      'permanent',
      () => Promise.reject(new TaskExecutionError('permanent', 'permanent')),
      'shared',
    );
    register(
      registry,
      'ok',
      async () => {
        /* 成功。 */
      },
      'shared',
    );
    const f = await fixture(registry);
    try {
      const temporary = enqueue(f.tasks, 'temporary').task;
      const permanent = enqueue(f.tasks, 'permanent').task;
      enqueue(f.tasks, 'ok');
      expect(await f.engine.runOnce()).toBe(true);
      expect(f.tasks.get(temporary.id)).toMatchObject({ status: 'pending', attemptCount: 1 });
      expect(f.tasks.get(temporary.id)?.availableAt).toBeGreaterThan(1_000);
      expect(await f.engine.runOnce()).toBe(true);
      expect(f.tasks.get(permanent.id)?.status).toBe('failed');
      expect(await f.engine.runOnce()).toBe(true);
      expect(f.queue.count({ statuses: ['succeeded'] })).toBe(1);
    } finally {
      await f.close();
    }
  });

  it('无容量的 affinity 不阻塞组内其他类型，领取异常不泄漏预留', async () => {
    const registry = new HandlerRegistry();
    register(
      registry,
      'a',
      async () => {
        /* 成功。 */
      },
      'shared',
    );
    register(
      registry,
      'b',
      async () => {
        /* 成功。 */
      },
      'shared',
    );
    let blockA = true;
    let reserved = 0;
    const executor: TaskExecutionPort = {
      execute: (task, context) => registry.execute(task.taskType, context, task.payload),
      reserve: (type) => {
        if (type === 'a' && blockA) return undefined;
        reserved++;
        return {
          execute: (task, context) => registry.execute(task.taskType, context, task.payload),
          release() {
            reserved--;
          },
        };
      },
    };
    const f = await fixture(registry, {}, executor);
    try {
      const a = enqueue(f.tasks, 'a').task;
      const b = enqueue(f.tasks, 'b').task;
      vi.spyOn(f.queue, 'claim').mockImplementationOnce(() => {
        throw new Error('claim unavailable');
      });
      await expect(f.engine.runOnce()).rejects.toThrow('claim unavailable');
      expect(reserved).toBe(0);
      expect(await f.engine.runOnce()).toBe(true);
      expect(f.tasks.get(b.id)?.status).toBe('succeeded');
      expect(f.tasks.get(a.id)?.status).toBe('pending');
      blockA = false;
      expect(await f.engine.runOnce()).toBe(true);
      expect(reserved).toBe(0);
    } finally {
      await f.close();
    }
  });

  it('类型并发覆盖不能放大共享队列默认额度，独立队列仍沿用既有额度', async () => {
    const registry = new HandlerRegistry();
    const release = Promise.withResolvers<undefined>();
    register(
      registry,
      'grouped',
      async () => {
        await release.promise;
      },
      'shared',
    );
    register(registry, 'solo', async () => {
      await release.promise;
    });
    const f = await fixture(registry, { taskTypeConcurrency: { grouped: 4, solo: 2 } });
    const executions: Promise<boolean>[] = [];
    try {
      for (const type of ['grouped', 'solo']) {
        enqueue(f.tasks, type);
        enqueue(f.tasks, type);
      }
      executions.push(f.engine.runOnce('grouped'));
      expect(await f.engine.runOnce('grouped')).toBe(false);
      executions.push(f.engine.runOnce('solo'), f.engine.runOnce('solo'));
      expect(f.queue.count({ statuses: ['running'] })).toBe(3);
    } finally {
      release.resolve(undefined);
      await Promise.allSettled(executions);
      await f.close();
    }
  });
});
