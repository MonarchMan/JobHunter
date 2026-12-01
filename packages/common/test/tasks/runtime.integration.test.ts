import { assertExamples } from '../../../../scripts/test/examples.js';
import { expect, it, vi } from 'vitest';
import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { z } from 'zod';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { createTaskRuntime } from '@jobhunter/common/task-runtime';
import { voidTaskOutputSchema } from '@jobhunter/common/tasks';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { ThreadTaskExecutor } from '../../src/tasks/execution/thread-executor.js';
import { AsyncSemaphore } from '../../src/tasks/concurrency/async-semaphore.js';
import { defineAgent, skillToolId } from '../../src/agent/index.js';
import type { TaskRuntimeContext } from '../../src/tasks/host/runtime.js';

assertExamples([true, false])(
  'waits for real short writer contention without replaying a model call, executionOnly=%s',
  async (executionOnly) => {
    const root = await createTemporaryDataRoot('runtime-writer-contention-');
    // 工作线程不得迁移；夹具先模拟宿主完成数据库初始化。
    openSqliteDatabase({ dataRoot: root.path }).close();
    let captured: TaskRuntimeContext | undefined;
    vi.stubGlobal('fetch', () => fetchImplementation());
    const application = createTaskRuntime(
      {
        dataRoot: root.path,
        executionOnly,
        periodicEnabled: false,
        model: {
          provider: 'openai-compatible',
          baseUrl: 'https://fixture.test/v1',
          apiKey: 'synthetic',
          model: 'fixture',
        },
      },
      [
        (context) => {
          captured = context;
          return { close: () => Promise.resolve() };
        },
      ],
    );
    const context = captured;
    if (!context?.runner) throw new Error('Missing fixture runner');
    let writer: Worker | undefined;
    const fetchImplementation = vi.fn(async () => {
      // 1、响应就绪时让独立线程持写锁，释放不依赖被 SQLite 同步等待阻塞的事件循环。
      writer = new Worker(
        `
        const { parentPort, workerData } = require('node:worker_threads');
        const Database = require(workerData.driver);
        const db = new Database(workerData.path);
        db.exec('BEGIN IMMEDIATE');
        parentPort.postMessage('locked');
        setTimeout(() => { db.exec('ROLLBACK'); db.close(); parentPort.close(); }, 350);
      `,
        {
          eval: true,
          workerData: {
            path: context.database.databasePath,
            driver: createRequire(import.meta.url).resolve('better-sqlite3'),
          },
        },
      );
      await new Promise<void>((resolve, reject) => {
        writer?.once('message', () => {
          resolve();
        });
        writer?.once('error', reject);
      });
      return Response.json({
        choices: [{ message: { content: '{"ok":true}' } }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      });
    });
    try {
      expect(context.database.client.pragma('busy_timeout', { simple: true })).toBe(5_000);
      // 2、模型只返回一次；账本和最终运行必须等到写锁释放后各自成功提交。
      const result = await context.runner.run({
        definition: defineAgent({
          key: 'writer-contention',
          outputSchemaVersion: '1',
          outputSchemaName: 'Fixture',
          systemPrompt: 'Synthetic contention fixture',
          inputSchema: z.object({}),
          outputSchema: z.object({ ok: z.boolean() }),
          toolIds: [],
          limits: {
            timeoutMs: 10_000,
            maxSteps: 1,
            maxInputTokens: 100,
            maxOutputTokens: 100,
            maxEstimatedCostMicros: 1000,
          },
        }),
        value: {},
        signal: new AbortController().signal,
      });
      expect(result.run.status).toBe('succeeded');
      expect(result.output).toEqual({ ok: true });
      expect(fetchImplementation).toHaveBeenCalledTimes(1);
      expect(
        context.database.client.prepare('SELECT state,status_code FROM model_requests').all(),
      ).toEqual([{ state: 'completed', status_code: 200 }]);
    } finally {
      await writer?.terminate();
      vi.unstubAllGlobals();
      await application.close();
      await root.cleanup();
    }
  },
);

it('keeps short writer waits only for a scheduler that delegates execution', async () => {
  const root = await createTemporaryDataRoot('scheduler-writer-wait-');
  let captured: TaskRuntimeContext | undefined;
  const application = createTaskRuntime(
    { dataRoot: root.path, periodicEnabled: false, executor: { execute: () => Promise.resolve() } },
    [
      (context) => {
        captured = context;
        return { close: () => Promise.resolve() };
      },
    ],
  );
  try {
    expect(captured?.database.client.pragma('busy_timeout', { simple: true })).toBe(100);
  } finally {
    await application.close();
    await root.cleanup();
  }
});

it('persists a running request before a model response crosses the concurrency limiter', async () => {
  const root = await createTemporaryDataRoot('jobhunter-runtime-model-observer-');
  const deferred = {
    started: (): void => undefined,
    finish: (response: Response): void => {
      void response;
    },
  };
  const started = new Promise<void>((resolve) => {
    deferred.started = resolve;
  });
  const response = new Promise<Response>((resolve) => {
    deferred.finish = resolve;
  });
  const fetcher = vi.fn<typeof fetch>(() => {
    deferred.started();
    return response;
  });
  vi.stubGlobal('fetch', fetcher);
  const capture: { context?: TaskRuntimeContext } = {};
  const application = createTaskRuntime(
    {
      dataRoot: root.path,
      periodicEnabled: false,
      model: {
        provider: 'openai-compatible',
        baseUrl: 'https://fixture.test/v1',
        apiKey: 'synthetic',
        model: 'fixture',
      },
    },
    [
      (context) => {
        context.agentSkills.register({
          id: 'interview',
          description: '模拟面试追问',
          file: new URL('../fixtures/interview-skill/SKILL.md', import.meta.url),
        });
        context.agentTools.register({
          key: 'fixture_lookup',
          description: 'Read a synthetic record.',
          readOnly: true,
          inputSchema: z.object({ id: z.string() }).strict(),
          outputSchema: z.object({ id: z.string() }).strict(),
          summarizeInput: () => ({}),
          summarizeOutput: () => ({}),
          execute: (input) => Promise.resolve(input),
        });
        return { close: () => Promise.resolve() };
      },
      (context) => {
        capture.context = context;
        return { close: () => Promise.resolve() };
      },
    ],
  );
  const runner = capture.context?.runner;
  const client = capture.context?.database.client;
  if (!runner || !client) throw new Error('Missing fixture runtime');
  const pending = runner.run({
    definition: defineAgent({
      key: 'observer-fixture',
      outputSchemaVersion: '1',
      outputSchemaName: 'Fixture',
      systemPrompt: 'Synthetic observer fixture',
      inputSchema: z.object({}),
      outputSchema: z.object({ ok: z.boolean() }),
      toolIds: ['fixture_lookup', skillToolId('interview')],
      limits: {
        timeoutMs: 10000,
        maxSteps: 1,
        maxInputTokens: 1000,
        maxOutputTokens: 100,
        maxEstimatedCostMicros: 1000,
      },
    }),
    authorizedToolIds: ['fixture_lookup', skillToolId('interview')],
    value: {},
    signal: new AbortController().signal,
  });
  try {
    await started;
    expect(fetcher.mock.calls[0]?.[1]?.body).toEqual(expect.stringContaining('模拟面试追问'));
    expect(fetcher.mock.calls[0]?.[1]?.body).not.toEqual(expect.stringContaining('具体决策'));
    expect(fetcher.mock.calls[0]?.[1]?.body).toEqual(expect.stringContaining('"required":["id"]'));
    const request = client.prepare('SELECT id,state FROM model_requests').get() as {
      id: string;
      state: string;
    };
    expect(request.state).toBe('running');
    deferred.finish(
      Response.json({
        choices: [{ message: { content: '{"ok":true}' } }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      }),
    );
    const result = await pending;
    expect(result.output).toEqual({ ok: true });
    expect(client.prepare('SELECT id,state FROM model_requests').all()).toEqual([
      { id: request.id, state: 'completed' },
    ]);
    expect(result.run.requestIds).toEqual([request.id]);
  } finally {
    deferred.finish(Response.json({ choices: [{ message: { content: '{"ok":true}' } }] }));
    await pending.catch(() => undefined);
    await application.close();
    vi.unstubAllGlobals();
    await root.cleanup();
  }
});

assertExamples(['SQLITE_BUSY_SNAPSHOT', 'maintenance'])(
  'recovers wrapped storage failures through the real pool instead of permanently failing: %s',
  async (code) => {
    const root = await createTemporaryDataRoot('jobhunter-thread-storage-recovery-');
    const entry = new URL('../fixtures/task-executor.ts', import.meta.url).href;
    const pool = new ThreadTaskExecutor(
      () =>
        new Worker(
          `require('tsx/esm/api').tsImport(${JSON.stringify(entry)}, require('node:url').pathToFileURL(process.cwd()+'/').href)`,
          { eval: true, execArgv: ['--conditions=development'] },
        ),
      new AsyncSemaphore(1),
    );
    const application = createTaskRuntime(
      { dataRoot: root.path, executor: pool, periodicEnabled: false },
      [
        ({ registry }) => {
          registry.register({
            taskType: 'fixture.storage-error',
            payloadSchema: z.object({ code: z.string() }),
            outputSchema: z.unknown(),
            defaultMaxAttempts: 2,
            leaseDurationMs: 10_000,
            execute: () => Promise.reject(new Error('Must execute in a worker thread')),
          });
          return { close: () => pool.close() };
        },
      ],
    );
    const database = openSqliteDatabase({ dataRoot: root.path });
    try {
      await pool.initialize();
      const queued = application.request?.('enqueue', {
        taskType: 'fixture.storage-error',
        payload: { code },
        idempotencyKey: 'storage-recovery',
      }) as { taskId: string };
      // 1、跨线程执行锁忙直接退避，不等待租约过期。
      expect(await application.engine.runOnce()).toBe(true);
      expect(application.request?.('query', { taskId: queued.taskId })).toMatchObject({
        status: 'pending',
        attemptCount: 1,
        errorCategory: null,
      });
      // 2、仅推进合成任务的退避时间，验证可再次领取并成功。
      database.client.prepare('UPDATE tasks SET available_at = 0 WHERE id = ?').run(queued.taskId);
      expect(await application.engine.runOnce()).toBe(true);
      expect(application.request?.('query', { taskId: queued.taskId })).toMatchObject({
        status: 'succeeded',
        attemptCount: 2,
      });
    } finally {
      database.close();
      await application.close();
      await root.cleanup();
    }
  },
);

it('does not claim without pool capacity and follows only the selected workflow children', async () => {
  const root = await createTemporaryDataRoot('jobhunter-runtime-workflow-');
  let allowed: string[] = [];
  let capacity = false;
  let enqueue!: (kind: string, key: string) => string;
  let childId = '';
  const application = createTaskRuntime(
    {
      dataRoot: root.path,
      periodicEnabled: false,
      rootTaskIds: () => allowed,
      executor: {
        reserve() {
          return capacity
            ? {
                execute: (_task, context) => {
                  if (_task.taskType === 'fixture.parent')
                    childId = enqueue('fixture.child', 'child');
                  context.signal.throwIfAborted();
                  return Promise.resolve();
                },
                release() {
                  /* synthetic reservation */
                },
              }
            : undefined;
        },
        execute: () => Promise.reject(new Error('Unreserved execution')),
      },
    },
    [
      (context) => {
        enqueue = (kind, key) =>
          context.tasks.enqueue({ taskType: kind, payload: {}, idempotencyKey: key }).task.id;
        for (const taskType of ['fixture.parent', 'fixture.child'])
          context.registry.register({
            taskType,
            payloadSchema: z.object({}),
            outputSchema: voidTaskOutputSchema,
            defaultMaxAttempts: 1,
            leaseDurationMs: 10_000,
            execute: () => Promise.resolve(),
          });
        return { close: () => Promise.resolve() };
      },
    ],
  );
  try {
    const selected = enqueue('fixture.parent', 'selected');
    const unrelated = enqueue('fixture.parent', 'unrelated');
    allowed = [selected];
    expect(await application.engine.runOnce('fixture.parent')).toBe(false);
    expect(application.request?.('query', { taskId: selected })).toMatchObject({
      status: 'pending',
      attemptCount: 0,
    });
    capacity = true;
    expect(await application.engine.runOnce('fixture.parent')).toBe(true);
    expect(childId).not.toBe('');
    expect(await application.engine.runOnce('fixture.child')).toBe(true);
    expect(await application.engine.runOnce('fixture.parent')).toBe(false);
    expect(application.request?.('workflow', [selected])).toHaveLength(2);
    expect(application.request?.('query', { taskId: unrelated })).toMatchObject({
      status: 'pending',
      attemptCount: 0,
    });
  } finally {
    await application.close();
    await root.cleanup();
  }
});

it('registers every module before schedules initialize and closes modules in reverse order', async () => {
  const root = await createTemporaryDataRoot('jobhunter-runtime-modules-');
  const events: string[] = [];
  const application = createTaskRuntime({ dataRoot: root.path }, [
    (context) => ({
      initialize() {
        // 1、初始化可以使用后续模块登记的任务，不依赖工厂排列顺序。
        context.tasks.enqueue({ taskType: 'fixture.echo', payload: {}, idempotencyKey: 'fixture' });
        events.push('initialized');
      },
      close() {
        events.push('first.closed');
        return Promise.resolve();
      },
    }),
    (context) => {
      context.registry.register({
        taskType: 'fixture.echo',
        payloadSchema: z.object({}),
        outputSchema: voidTaskOutputSchema,
        defaultMaxAttempts: 1,
        leaseDurationMs: 1_000,
        execute() {
          events.push('executed');
          return Promise.resolve();
        },
      });
      return {
        close() {
          events.push('second.closed');
          return Promise.resolve();
        },
      };
    },
  ]);
  try {
    expect(await application.engine.runOnce('fixture.echo')).toBe(true);
    await Promise.all([application.close(), application.close()]);
    expect(events).toEqual(['initialized', 'executed', 'second.closed', 'first.closed']);
  } finally {
    await application.close();
    await root.cleanup();
  }
});

it('releases all modules and the database even when a module close fails', async () => {
  const root = await createTemporaryDataRoot('jobhunter-runtime-close-failure-');
  let firstClosed = false;
  const application = createTaskRuntime({ dataRoot: root.path }, [
    () => ({
      close() {
        firstClosed = true;
        return Promise.resolve();
      },
    }),
    () => ({
      close() {
        return Promise.reject(new Error('fixture close failed'));
      },
    }),
  ]);
  try {
    await expect(application.close()).rejects.toBeInstanceOf(AggregateError);
    expect(firstClosed).toBe(true);
    // 1、关闭失败也不保留数据库连接，下一宿主可以重新打开。
    const database = openSqliteDatabase({ dataRoot: root.path });
    database.close();
  } finally {
    await root.cleanup();
  }
});
