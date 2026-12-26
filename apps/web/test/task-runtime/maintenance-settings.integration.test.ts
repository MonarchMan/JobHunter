import { mkdir, readFile, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import {
  createCleanupTaskHandler,
  defaultCleanupPolicy,
} from '@jobhunter/common/operations/cleanup-handler';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { HandlerRegistry, ScheduleService, TaskService } from '@jobhunter/common/tasks';
import { createMaintenanceSettingsService } from '../../src/server/maintenance-settings.js';
import { createProductionTaskApplication } from '../../src/server/task-runtime.js';

it('previews both cleanup scopes without creating tasks or applying policy changes', async () => {
  const root = await createTemporaryDataRoot('maintenance-preview-');
  const database = openSqliteDatabase({ dataRoot: root.path });
  try {
    // 1、临时目录内放入一个超过安全窗口的文件，预览后仍能读取。
    const directory = path.join(root.path, 'artifacts', 'fixture');
    const file = path.join(directory, 'orphan');
    await mkdir(directory, { recursive: true });
    await writeFile(file, 'fixture');
    const old = new Date(Date.now() - 2 * 86_400_000);
    await utimes(file, old, old);
    const registry = new HandlerRegistry();
    registry.register(createCleanupTaskHandler({ unavailable: true }));
    const queue = SqliteTaskRepository.forRegistry(database.client, registry);
    const runtime = {
      queue,
      clock: { now: () => utcInstant(Date.now()) },
      ids: new SystemIdGenerator(),
    };
    const schedules = new ScheduleService(runtime, registry);
    const service = createMaintenanceSettingsService(database.client, schedules, root.path);
    const cleanup = await service.previewCleanup({ ...defaultCleanupPolicy, observationsDays: 10 });
    expect(cleanup.confirmationToken).toBeTruthy();
    expect(cleanup.counts.orphan_file).toBe(1);
    await expect(readFile(file, 'utf8')).resolves.toBe('fixture');
    expect(service.cleanupPolicy()).toEqual(defaultCleanupPolicy);
    const policy = { retentionDays: 42, intervalHours: 6 };
    const preview = service.previewRetention(policy);
    expect(preview).toMatchObject({ enabled: false, deleted: 0, policy });
    expect(preview.confirmationToken).toBeTruthy();
    expect(database.client.prepare('SELECT count(*) FROM tasks').pluck().get()).toBe(0);

    // 2、确认后才启动执行器，验证其能复核设置页签发的令牌。
    const tasks = new TaskService(runtime, registry);
    const submitted = tasks.enqueue({
      taskType: 'maintenance.cleanup',
      payload: { action: 'confirm', confirmationToken: cleanup.confirmationToken },
      idempotencyKey: 'settings:cleanupConfirm:fixture',
    });
    const worker = createProductionTaskApplication({ dataRoot: root.path, periodicEnabled: false });
    try {
      await worker.engine.runOnce('maintenance.cleanup');
      expect(queue.get(submitted.task.id)).toMatchObject({
        status: 'succeeded',
        result: { deleted: 1, bytes: 7 },
      });
      await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' });
      expect(database.client.prepare('SELECT count(*) FROM tasks').pluck().get()).toBe(1);
    } finally {
      await worker.close();
    }
  } finally {
    database.close();
    await root.cleanup();
  }
});

it('persists one cleanup policy for manual settings and the weekly schedule', async () => {
  const root = await createTemporaryDataRoot('maintenance-settings-');
  const database = openSqliteDatabase({ dataRoot: root.path });
  try {
    const registry = new HandlerRegistry();
    registry.register(createCleanupTaskHandler({ unavailable: true }));
    const queue = SqliteTaskRepository.forRegistry(database.client, registry);
    const schedules = new ScheduleService(
      { queue, clock: { now: () => utcInstant(1000) }, ids: new SystemIdGenerator() },
      registry,
    );
    const service = createMaintenanceSettingsService(database.client, schedules, root.path);
    expect(service.cleanupPolicy()).toEqual(defaultCleanupPolicy);
    const policy = { sourceDetailsDays: 10, observationsDays: 20, failedAgentRunsDays: 30 };
    expect(service.updateCleanupPolicy(policy)).toEqual(policy);
    expect(service.cleanupPolicy()).toEqual(policy);
    expect(schedules.list('maintenance.cleanup:')).toHaveLength(1);
    expect(schedules.list('maintenance.cleanup:')[0]).toMatchObject({
      scheduleKey: 'maintenance.cleanup:weekly',
      cronExpression: '0 4 * * 0',
      payload: policy,
    });
  } finally {
    database.close();
    await root.cleanup();
  }
});
