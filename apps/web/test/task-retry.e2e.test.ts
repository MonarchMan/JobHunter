import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { describe, expect, it } from 'vitest';
import { createLocalWebContainer } from '../src/server/container.js';
import { detailBatchIds as ids, seedTaskDetailBatches } from './fixtures/task-detail-batches.js';

/** 使用真实队列和隔离 SQLite，不启动 Worker 或访问招聘网站。 */
async function fixture(): Promise<{
  service: ReturnType<typeof createLocalWebContainer>['services']['diagnostics'];
  extensions: ReturnType<typeof createLocalWebContainer>['services']['extensions'];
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
    extensions: container.services.extensions,
    client: database.client,
    async close() {
      database.close();
      container.close();
      await root.cleanup();
    },
  };
}

describe('失败任务统一重试', () => {
  it('停用扩展时禁止详情、探活和列表重新入队，原检查点与令牌均保留', async () => {
    const f = await fixture();
    try {
      const command = {
        kind: 'retry' as const,
        taskId: ids.batch,
        idempotencyToken: 'disabled-retry-001',
      };
      const before = f.service.getTask(ids.batch);
      f.extensions.set('industry.internet-technology', false);
      expect(() => f.service.mutate(command)).toThrow('所属扩展已禁用');
      expect(f.service.getTask(ids.batch)).toEqual(before);
      f.client.prepare("UPDATE tasks SET status='cancelled' WHERE id=?").run(ids.parent);
      const parent = { ...command, taskId: ids.parent };
      expect(() => f.service.mutate(parent)).toThrow('所属扩展已禁用');
      f.client
        .prepare(
          `UPDATE tasks SET task_type='source.sync',
             private_state=json_set(private_state,'$.trigger','manual') WHERE id=?`,
        )
        .run(ids.parent);
      expect(() => f.service.mutate(parent)).toThrow('所属扩展已禁用');
      expect(f.client.prepare('SELECT count(*) FROM task_retry_logs').pluck().get()).toBe(0);

      f.extensions.set('industry.internet-technology', true);
      expect(f.service.mutate(command)).toMatchObject({ task: { deduplicated: false } });
      f.extensions.set('industry.internet-technology', false);
      expect(f.service.mutate(command)).toMatchObject({ task: { deduplicated: true } });
    } finally {
      await f.close();
    }
  });

  it('批量恢复仅核对剩余来源，全部发现完成后仍允许重试评分', async () => {
    const f = await fixture();
    try {
      const command = {
        kind: 'retry' as const,
        taskId: ids.parent,
        idempotencyToken: 'pending-retry-001',
      };
      const sourceIds = ['meituan.intern', 'tencent.intern'].map((key) =>
        f.client.prepare('SELECT id FROM job_sources WHERE adapter_key=?').pluck().get(key),
      );
      const runs = sourceIds.map((sourceId) => ({
        sourceId,
        runId: ids.parent,
        status: 'succeeded',
        coverage: 'complete',
      }));
      f.client
        .prepare(
          `UPDATE tasks SET task_type='source.sync', status='failed', private_state=?,
          public_state=? WHERE id=?`,
        )
        .run(
          JSON.stringify({ sourceIds, trigger: 'manual' }),
          JSON.stringify({ runs: runs.slice(0, 1), accJobIds: ['job'] }),
          ids.parent,
        );
      f.extensions.set('industry.internet-technology', false);
      expect(() => f.service.mutate(command)).toThrow('所属扩展已禁用');
      f.client
        .prepare('UPDATE tasks SET public_state=? WHERE id=?')
        .run(JSON.stringify({ runs, accJobIds: ['job'] }), ids.parent);
      expect(f.service.mutate(command)).toMatchObject({ kind: 'accepted' });
    } finally {
      await f.close();
    }
  });

  it('平台停用后只允许重试断开连接', async () => {
    const f = await fixture();
    try {
      const command = {
        kind: 'retry' as const,
        taskId: ids.parent,
        idempotencyToken: 'platform-retry-001',
      };
      f.extensions.set('platform.boss', false);
      const setAction = f.client.prepare(
        "UPDATE tasks SET task_type='platform.boss', status='failed', private_state=? WHERE id=?",
      );
      setAction.run(JSON.stringify({ action: 'acquire', generation: 1 }), ids.parent);
      expect(() => f.service.mutate(command)).toThrow('该平台扩展已禁用');
      setAction.run(JSON.stringify({ action: 'disconnect', generation: 1 }), ids.parent);
      expect(f.service.mutate(command)).toMatchObject({ kind: 'accepted' });
    } finally {
      await f.close();
    }
  });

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
