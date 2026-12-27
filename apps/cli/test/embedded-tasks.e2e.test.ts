import { periodicConfigProjection } from '@jobhunter/common/persistence/periodic-config';
import { expect, it } from 'vitest';
import { setTimeout } from 'node:timers/promises';
import { cliFixture } from './fixtures/database.js';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { parseId, utcInstant } from '@jobhunter/common/domain';
import {
  requestTaskService,
  taskHostConfiguration,
  acquireTaskServiceLock,
} from '@jobhunter/common/task-host-runtime';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { command } from './fixtures/cli.js';

it('CLI 查询不建计划，启动线程只处理指定任务，关闭时释放桥接', async () => {
  const { container, config, database } = await cliFixture();
  const serviceInput = {
    dataRoot: database.dataRoot,
    configuration: taskHostConfiguration(config),
  };
  if (!container.task) throw new Error('Missing CLI task service');
  container.task.list({});
  expect(
    database.client.prepare(`SELECT count(*) FROM ${periodicConfigProjection}`).pluck().get(),
  ).toBe(0);
  const queue = new SqliteTaskRepository(database.client);
  // 1、失效研究上下文会在本地校验失败，不调用外部模型或浏览器。
  const target = parseId('018f0000-0000-7000-8000-00000000d301', 'Task');
  const unrelated = parseId('018f0000-0000-7000-8000-00000000d302', 'Task');
  for (const id of [target, unrelated])
    queue.enqueue({
      id,
      taskType: 'interview.experience-research.execute',
      payload: {
        requestId: id,
        requestFingerprint: 'a'.repeat(64),
        expectedRevision: 0,
        executorKey: 'configured-model',
      },
      priority: 0,
      idempotencyKey: id,
      concurrencyKey: null,
      availableAt: utcInstant(1),
      createdAt: utcInstant(1),
    });
  // 2、指定目标任务执行完毕后，无关任务仍需留在队列。
  await expect(container.task.wait(target, AbortSignal.timeout(90_000))).resolves.toMatchObject({
    status: 'failed',
    errorCategory: 'cancelled',
  });
  await setTimeout(200);
  expect(queue.get(unrelated)?.status).toBe('pending');
  // 3、关闭幂等，退出后允许直接重新打开数据库。
  await container.close();
  await container.close();
  expect(queue.get(target)?.status).toBe('failed');
  await expect(requestTaskService({ ...serviceInput, method: 'ping' })).rejects.toThrow();
}, 180_000);
it('exports a bounded safe timeline as JSON while a host owns the data directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jobhunter-cli-logs-'));
  const release = acquireTaskServiceLock(root, 'web');
  try {
    await mkdir(join(root, 'logs'), { recursive: true });
    await writeFile(
      join(root, 'logs/jobhunter.log'),
      JSON.stringify({
        time: '2026-11-10T00:00:00Z',
        level: 50,
        event: 'fixture',
        taskId: 'task-1',
        token: 'private',
      }) + '\n',
    );
    const { exitCode, body, stderr } = await command(root, ['logs', '--task', 'task-1'], {
      workspaceRoot: root,
    });
    expect(exitCode).toBe(0);
    expect(stderr).toBe('');
    expect(body).toMatchObject({ data: { events: [expect.anything()] } });
    expect(JSON.stringify(body)).not.toContain('private');
  } finally {
    release?.();
    await rm(root, { recursive: true, force: true });
  }
});
