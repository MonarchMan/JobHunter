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
  it('详情批次只有一个可调度 ID，重试保留成功位置并清除旧错误', async () => {
    const f = await fixture();
    try {
      const task = f.service.getTask(ids.batch);
      expect(task).toMatchObject({
        queueManaged: true,
        jobDetailBatch: { counts: { total: 27, succeeded: 25, failed: 2 } },
      });
      expect(JSON.stringify(task)).not.toContain('private-fixture-body');
      const command = {
        kind: 'retry' as const,
        taskId: ids.batch,
        idempotencyToken: 'retry-batch-001',
      };
      expect(f.service.mutate(command)).toMatchObject({
        kind: 'accepted',
        task: { taskId: ids.batch, status: 'pending' },
      });
      expect(f.service.mutate(command)).toMatchObject({ task: { deduplicated: true } });
      expect(f.service.getTask(ids.batch)).toMatchObject({
        errorSummary: null,
        jobDetailBatch: { counts: { failed: 0 } },
      });
      expect(
        f.client
          .prepare("SELECT json_array_length(private_state,'$.completed') FROM tasks WHERE id=?")
          .pluck()
          .get(ids.batch),
      ).toBe(25);
      expect(f.service.getTask(ids.otherBatch)?.status).toBe('failed');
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
