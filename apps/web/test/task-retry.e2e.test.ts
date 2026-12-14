import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { describe, expect, it } from 'vitest';
import { createLocalWebContainer } from '../src/server/container.js';
import { detailBatchIds as ids, seedTaskDetailBatches } from './fixtures/task-detail-batches.js';

/** 使用真实队列和隔离 SQLite，不启动 Worker 或访问招聘网站。 */
async function fixture(): Promise<{
  service: ReturnType<typeof createLocalWebContainer>['services']['diagnostics'];
  client: ReturnType<typeof openSqliteDatabase>['client'];
  close: () => Promise<void>;
}> {
  const root = await createTemporaryDataRoot('jobhunter-task-retry-');
  const bootstrap = resolveBootstrapConfig({
    cli: { dataRoot: root.path },
    environment: {},
    cwd: root.path,
  });
  const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
  const database = openSqliteDatabase({ dataRoot: root.path });
  seedTaskDetailBatches(database.client, '018f0000-0000-7000-8000-000000000212');
  return {
    service: container.services.diagnostics,
    client: database.client,
    async close() {
      database.close();
      container.close();
      await root.cleanup();
    },
  };
}

describe('失败任务统一重试', () => {
  it('批次分页展示安全子任务，永久错误和已耗尽自动预算的子任务仍可独立重试', async () => {
    const f = await fixture();
    try {
      const first = f.service.listTaskBatchChildren(ids.batch);
      expect(first?.pagination).toMatchObject({ total: 27, current: 1, totalPages: 2 });
      expect(first?.tasks).toHaveLength(25);
      expect(first?.tasks[0]).toMatchObject({
        id: ids.child(0),
        queueManaged: true,
        status: 'failed',
      });
      expect(JSON.stringify(first)).not.toContain('private-fixture-body');
      expect(JSON.stringify(first)).not.toContain('discovered');
      expect(f.service.listTaskBatchChildren(ids.batch, 99)?.tasks).toHaveLength(2);
      expect(f.service.listTaskBatchChildren(ids.child(0))).toBeNull();
      expect(() => f.service.listTaskBatchChildren(ids.batch, 0)).toThrow();
      const command = {
        kind: 'retry' as const,
        taskId: ids.child(0),
        idempotencyToken: 'single-retry-001',
      };
      expect(f.service.mutate(command)).toMatchObject({
        kind: 'accepted',
        task: { taskId: ids.child(0), status: 'pending', deduplicated: false },
      });
      expect(f.service.mutate(command)).toMatchObject({ task: { deduplicated: true } });
      expect(f.service.getTask(ids.child(1))?.status).toBe('failed');
      expect(
        f.client.prepare('SELECT parent_task_id FROM tasks WHERE id=?').get(ids.child(0)),
      ).toEqual({ parent_task_id: ids.parent });
      // 新一轮失败保留原任务身份，但新的手动操作必须能够重新入队。
      f.client
        .prepare("UPDATE tasks SET status='failed', attempt_count=6, finished_at=200 WHERE id=?")
        .run(ids.child(0));
      expect(f.service.mutate(command)).toMatchObject({
        task: { status: 'failed', deduplicated: true },
      });
      expect(f.service.mutate({ ...command, idempotencyToken: 'single-retry-002' })).toMatchObject({
        task: { status: 'pending', deduplicated: false },
      });
    } finally {
      await f.close();
    }
  });

  it('运行中的批次只重试失败项，重复令牌不会重放或扩大到后来失败的项', async () => {
    const f = await fixture();
    try {
      expect(f.service.getTaskBatch(ids.batch)).toMatchObject({
        status: 'running',
        jobDetailBatch: { counts: { failed: 2 } },
      });
      const command = {
        kind: 'retry_batch' as const,
        taskId: ids.batch,
        idempotencyToken: 'batch-retry-001',
      };
      expect(f.service.mutate(command)).toEqual({
        kind: 'batch_accepted',
        retried: 2,
        deduplicated: false,
      });
      expect(f.service.mutate(command)).toEqual({
        kind: 'batch_accepted',
        retried: 0,
        deduplicated: true,
      });
      for (const [index, status] of [
        [0, 'pending'],
        [1, 'pending'],
        [2, 'running'],
        [3, 'pending'],
        [4, 'cancelled'],
        [5, 'succeeded'],
        [27, 'failed'],
      ] as const) {
        expect(f.service.getTask(ids.child(index))?.status).toBe(status);
      }
      expect(f.service.getTaskBatch(ids.batch)?.jobDetailBatch?.counts).toMatchObject({
        total: 27,
        failed: 0,
      });
      f.client
        .prepare(
          "UPDATE tasks SET status='failed', attempt_count=6, finished_at=200 WHERE id IN (?, ?)",
        )
        .run(ids.child(0), ids.child(2));
      expect(f.service.mutate(command)).toMatchObject({ retried: 0, deduplicated: true });
      expect(f.service.getTask(ids.child(2))?.status).toBe('failed');
      expect(f.service.mutate({ ...command, idempotencyToken: 'batch-retry-002' })).toMatchObject({
        retried: 2,
        deduplicated: false,
      });
      expect(f.service.mutate({ ...command, taskId: ids.child(0) })).toEqual({ kind: 'not_found' });
    } finally {
      await f.close();
    }
  });

  it('批次中后续任务无法入队时回滚已经处理的成员及重试日志', async () => {
    const f = await fixture();
    try {
      const command = {
        kind: 'retry_batch' as const,
        taskId: ids.batch,
        idempotencyToken: 'batch-rollback-001',
      };
      f.client
        .prepare(
          'UPDATE tasks SET concurrency_key=(SELECT concurrency_key FROM tasks WHERE id=?) WHERE id=?',
        )
        .run(ids.child(1), ids.child(3));
      expect(() => f.service.mutate(command)).toThrow(TypeError);
      expect(f.service.getTask(ids.child(0))?.status).toBe('failed');
      expect(f.client.prepare('SELECT COUNT(*) AS total FROM task_retry_logs').get()).toEqual({
        total: 0,
      });
      f.client.prepare('UPDATE tasks SET concurrency_key=NULL WHERE id=?').run(ids.child(3));
      expect(f.service.mutate(command)).toMatchObject({ retried: 2, deduplicated: false });
    } finally {
      await f.close();
    }
  });

  it('没有独立 Handler 的审计记录不伪装成普通队列任务', async () => {
    const f = await fixture();
    try {
      f.client
        .prepare("UPDATE tasks SET task_type='maintenance.sqlite', status='failed' WHERE id=?")
        .run(ids.parent);
      expect(f.service.getTask(ids.parent)?.queueManaged).toBe(false);
      expect(() =>
        f.service.mutate({
          kind: 'retry',
          taskId: ids.parent,
          idempotencyToken: 'audit-retry-001',
        }),
      ).toThrow('outside');
    } finally {
      await f.close();
    }
  });
});
