import { SystemIdGenerator, parseId, utcInstant, type TaskId } from '@jobhunter/common/domain';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { HandlerRegistry, TaskService } from '@jobhunter/common/tasks';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { firstPartySourceCatalog } from '@jobhunter/recruitment/catalog-data';
import { expect, it, vi } from 'vitest';
import { SqliteSettingsStore } from '../src/persistence/settings.js';
import { seedSourceCatalog } from '../src/persistence/source-catalog-seed.js';
import { SqliteSyncRepository } from '../src/persistence/sync-repository.js';
import { collectionRetryGuards } from '../src/sync/collection-retry.js';
import { createSourceJobDetailTaskHandler } from '../src/sync/job-detail-handler.js';
import { createSourceSyncTaskHandler } from '../src/sync/job-sync-handler.js';

/** 复用生产的恢复规则和事务，直接构造旧执行以覆盖当前入口已不能创建的历史输入。 */
async function fixture(): Promise<{
  db: ReturnType<typeof openSqliteDatabase>['client'];
  sources: SqliteSyncRepository;
  queue: SqliteTaskRepository;
  settings: SqliteSettingsStore;
  tasks: TaskService;
  source(key: string): string;
  running(payload: unknown, checkpoint: unknown, taskType?: string): TaskId;
  close(): Promise<void>;
}> {
  const root = await createTemporaryDataRoot('jh-collection-retry-');
  const database = openSqliteDatabase({ dataRoot: root.path });
  const db = database.client;
  const catalog = firstPartySourceCatalog.filter(({ company }) =>
    ['tencent', 'meituan'].includes(company.slug),
  );
  seedSourceCatalog(db, catalog);
  const settings = new SqliteSettingsStore(db);
  settings.setSourceSyncChannel('intern', utcInstant(1));
  const sources = new SqliteSyncRepository(db);
  const guards = collectionRetryGuards(sources, { enabledPlatforms: () => [] });
  const registry = new HandlerRegistry();
  const run = vi.fn((): never => {
    throw new Error('恢复测试不得访问官网');
  });
  registry.register(createSourceSyncTaskHandler({ run }), guards.sync);
  registry.register(createSourceJobDetailTaskHandler({ run }), guards.detail);
  const queue = SqliteTaskRepository.forRegistry(db, registry);
  const ids = new SystemIdGenerator();
  const tasks = new TaskService({ queue, ids, clock: { now: () => utcInstant(5) } }, registry);
  return {
    db,
    sources,
    queue,
    settings,
    tasks,
    source(key: string): string {
      const id = catalog.flatMap(({ sources }) => sources).find((s) => s.adapterKey === key)?.id;
      if (!id) throw new Error(`缺少来源 ${key}`);
      return id;
    },
    running(payload: unknown, checkpoint: unknown, taskType = 'source.sync') {
      const id = parseId(ids.generate(), 'Task');
      db.prepare(
        `INSERT INTO tasks(id, task_type, private_state, public_state, status, idempotency_key,
           attempt_count, lease_owner, lease_expires_at, available_at, created_at, started_at)
         VALUES (?,?,?,?,'running',?,1,'worker',10,1,1,2)`,
      ).run(id, taskType, JSON.stringify(payload), JSON.stringify(checkpoint), id);
      return id;
    },
    async close() {
      database.close();
      await root.cleanup();
    },
  };
}

it('自动退避和租约恢复隔离损坏的来源配置与历史输入，保留进度并允许修复后重试', async () => {
  const f = await fixture();
  try {
    const sourceId = f.source('tencent.intern');
    const payload = { sourceId, trigger: 'manual' };
    const progress = { runs: [], accJobIds: ['job'] };
    const policy = f.db
      .prepare('SELECT sync_policy_json FROM job_sources WHERE id=?')
      .pluck()
      .get(sourceId);
    const update = f.db.prepare('UPDATE job_sources SET sync_policy_json=? WHERE id=?');
    update.run('{}', sourceId);
    const failed = f.running(payload, progress);
    expect(
      f.queue.reschedule({
        taskId: failed,
        workerId: 'worker',
        occurredAt: utcInstant(3),
        availableAt: utcInstant(5),
      }),
    ).toBe(false);
    const expired = f.running(payload, progress);
    const detailProgress = { completed: [0], failures: [] };
    const legacy = f.running({ sourceId }, detailProgress, 'source.job-detail');
    const healthy = f.running({ ...payload, sourceId: f.source('meituan.intern') }, progress);
    expect(f.queue.recoverExpired(utcInstant(11))).toEqual({ recovered: 1, exhausted: 2 });
    expect(f.tasks.get(healthy)).toMatchObject({
      status: 'pending',
      payload: { resume: progress },
    });
    expect(f.tasks.get(legacy)).toMatchObject({
      status: 'failed',
      errorCategory: 'invalid_config',
      result: detailProgress,
    });
    for (const taskId of [failed, expired]) {
      expect(f.tasks.get(taskId)).toMatchObject({
        status: 'failed',
        errorCategory: 'invalid_config',
        result: progress,
      });
      expect(() => f.tasks.retryFailed(taskId, 'retry')).toThrow('来源配置无效');
    }
    update.run(policy, sourceId);
    expect(f.tasks.retryFailed(failed, 'retry')).toMatchObject({
      kind: 'enqueued',
      task: { payload: { resume: progress } },
    });
  } finally {
    await f.close();
  }
});

it('数据库读取错误仍回滚启动恢复事务', async () => {
  const f = await fixture();
  try {
    const taskId = f.running({ sourceId: f.source('tencent.intern'), trigger: 'manual' }, null);
    const busy = Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' });
    vi.spyOn(f.sources, 'getSource').mockImplementationOnce(() => {
      throw busy;
    });
    expect(() => {
      f.queue.revokePreviousExecutions(utcInstant(5));
    }).toThrow(busy);
    expect(f.tasks.get(taskId)).toMatchObject({ status: 'running', leaseExpiresAt: 10 });
    f.queue.revokePreviousExecutions(utcInstant(5));
    expect(f.tasks.get(taskId)?.status).toBe('pending');
  } finally {
    await f.close();
  }
});

it('切换和重新应用渠道时保留评分及仅剩当前渠道的批次，撤销待采集旧渠道的批次', async () => {
  const f = await fixture();
  try {
    const sourceId = f.source('tencent.intern');
    const run = { sourceId, runId: 'run', status: 'succeeded', coverage: 'complete' };
    const progress = { runs: [run], accJobIds: ['job'] };
    const scoring = f.running({ sourceId, trigger: 'manual' }, progress);
    f.queue.revokePreviousExecutions(utcInstant(4));
    const mixed = f.tasks.enqueue({
      taskType: 'source.sync',
      payload: {
        sourceIds: [sourceId, f.source('tencent.campus')],
        trigger: 'retry',
        resume: progress,
      },
      idempotencyKey: 'mixed',
    }).task;
    const old = f.tasks.enqueue({
      taskType: 'source.sync',
      payload: {
        sourceIds: [sourceId, f.source('meituan.intern')],
        trigger: 'retry',
        resume: progress,
      },
      idempotencyKey: 'old',
    }).task;
    f.settings.setSourceSyncChannel('campus', utcInstant(6));
    f.settings.setSourceSyncChannel('campus', utcInstant(7));
    expect(f.tasks.get(scoring)).toMatchObject({
      status: 'pending',
      payload: { resume: progress },
    });
    expect(f.tasks.get(mixed.id)?.status).toBe('pending');
    expect(f.tasks.get(old.id)?.status).toBe('cancelled');
  } finally {
    await f.close();
  }
});
