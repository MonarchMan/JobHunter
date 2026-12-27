import { persistOfficialJob } from '../fixtures/official-job.js';
import { cleanupParticipants } from '../../src/server/maintenance-participants.js';
import { CleanupService } from '@jobhunter/common/operations/cleanup-service';
import { testDatabase } from '../fixtures/database.js';
import { mkdir, readFile, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DataRootCleanupFileStore,
  SqliteCleanupRepository,
} from '@jobhunter/common/persistence/cleanup';
import { SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import {
  createCleanupTaskHandler,
  defaultCleanupPolicy,
} from '@jobhunter/common/operations/cleanup-handler';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { HandlerRegistry, ScheduleService, TaskService } from '@jobhunter/common/tasks';
import { createMaintenanceSettingsService } from '../../src/server/maintenance-settings.js';
import { createProductionTaskApplication } from '../../src/server/task-runtime.js';

const dayMs = 24 * 60 * 60 * 1_000;

/** 清理时同时检查招聘和画像引用。 */
function cleanupRepository({
  client,
}: Awaited<ReturnType<typeof testDatabase>>): SqliteCleanupRepository {
  const { participants, references } = cleanupParticipants(client);
  return new SqliteCleanupRepository(client, participants, references);
}
describe('cleanup infrastructure', () => {
  it('deletes only confirmed old candidates and keeps young files and runs', async () => {
    const handle = await testDatabase();
    const now = Date.now();
    const insert = handle.client.prepare(`INSERT INTO agent_runs
      (id, agent_key, definition_hash, model_config_hash, input_hash, cache_key, status, started_at, finished_at)
      VALUES (?, 'fixture','definition', ?, ?, ?, 'failed', ?, ?)`);
    insert.run('old-failed', 'a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64), 1, 2);
    insert.run('young-failed', 'd'.repeat(64), 'e'.repeat(64), 'f'.repeat(64), now, now);
    const artifactDirectory = path.join(handle.path, 'artifacts', 'fixture');
    await mkdir(artifactDirectory, { recursive: true });
    const oldFile = path.join(artifactDirectory, 'old');
    const youngFile = path.join(artifactDirectory, 'young');
    await writeFile(oldFile, 'old');
    await writeFile(youngFile, 'young');
    await utimes(oldFile, new Date(now - 2 * dayMs), new Date(now - 2 * dayMs));

    const files = new DataRootCleanupFileStore(handle.path);
    const service = new CleanupService({
      repository: cleanupRepository(handle),
      files,
    });
    const plan = await service.plan(
      { sourceDetailsDays: 30, observationsDays: 90, failedAgentRunsDays: 30 },
      { now },
    );
    expect(plan.candidates).toMatchObject([
      { kind: 'agent_run', id: 'old-failed' },
      { kind: 'orphan_file', relativePath: 'artifacts/fixture/old' },
    ]);

    await service.execute(plan.confirmationToken, { now: now + 1 });
    expect(handle.client.prepare('SELECT id FROM agent_runs ORDER BY id').pluck().all()).toEqual([
      'young-failed',
    ]);
    await expect(readFile(youngFile, 'utf8')).resolves.toBe('young');
    await expect(readFile(oldFile, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(files.remove(['../outside'])).rejects.toThrow(/artifact root/);
  });

  it('removes expired observations and source detail cache entries independently', async () => {
    const handle = await testDatabase();
    persistOfficialJob(handle);
    handle.client.exec(`
      UPDATE tasks SET status='succeeded',finished_at=2;
        INSERT INTO source_job_details
          (source_id, external_job_id, list_content_hash, adapter_version, detail_json,
           status, fetched_at, updated_at)
SELECT source_id,external_job_id,content_hash,'1','{}','succeeded',1,1 FROM jobs;
      `);
    const repository = cleanupRepository(handle);
    const cutoffs = { sourceDetailsBefore: 10, observationsBefore: 10, agentRunsBefore: 10 };
    const first = repository.listCandidates(cutoffs);
    expect(first).toEqual([
      expect.objectContaining({ kind: 'observation' }),
      expect.objectContaining({ kind: 'source_detail', relativePath: null, bytes: 0 }),
    ]);
    repository.deleteCandidates(first);
    expect(handle.client.prepare('SELECT count(*) FROM job_observations').pluck().get()).toBe(0);
    expect(handle.client.prepare('SELECT count(*) FROM source_job_details').pluck().get()).toBe(0);
    expect(handle.client.prepare(`SELECT count(*) FROM jobs`).pluck().get()).toBe(1);
  });
});

it('预览不改变清理策略，确认后才删除，保存新策略同步到周计划', async () => {
  const database = await testDatabase();
  // 1、临时目录内放入一个超过安全窗口的文件，预览后仍能读取。
  const directory = path.join(database.path, 'artifacts', 'fixture');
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
  const service = createMaintenanceSettingsService(database.client, schedules, database.path);
  const cleanup = await service.previewCleanup({ ...defaultCleanupPolicy, observationsDays: 10 });
  expect(cleanup.confirmationToken).toBeTruthy();
  expect(cleanup.counts.orphan_file).toBe(1);
  await expect(readFile(file, 'utf8')).resolves.toBe('fixture');
  expect(service.cleanupPolicy()).toEqual(defaultCleanupPolicy);
  const retention = { retentionDays: 42, intervalHours: 6 };
  const preview = service.previewRetention(retention);
  expect(preview).toMatchObject({ enabled: false, deleted: 0, policy: retention });
  expect(preview.confirmationToken).toBeTruthy();
  expect(database.client.prepare('SELECT count(*) FROM tasks').pluck().get()).toBe(0);

  // 2、确认后才启动执行器，验证其能复核设置页签发的令牌。
  const tasks = new TaskService(runtime, registry);
  const submitted = tasks.enqueue({
    taskType: 'maintenance.cleanup',
    payload: { action: 'confirm', confirmationToken: cleanup.confirmationToken },
    idempotencyKey: 'settings:cleanupConfirm:fixture',
  });
  const worker = createProductionTaskApplication({
    dataRoot: database.path,
    periodicEnabled: false,
  });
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
  const policy = { sourceDetailsDays: 10, observationsDays: 20, failedAgentRunsDays: 30 };
  expect(service.updateCleanupPolicy(policy)).toEqual(policy);
  expect(service.cleanupPolicy()).toEqual(policy);
  expect(schedules.list('maintenance.cleanup:')).toHaveLength(1);
  expect(schedules.list('maintenance.cleanup:')[0]).toMatchObject({
    scheduleKey: 'maintenance.cleanup:weekly',
    cronExpression: '0 4 * * 0',
    payload: policy,
  });
});
