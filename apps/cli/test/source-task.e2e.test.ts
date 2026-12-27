import type { TaskRecord } from '@jobhunter/common/tasks';
import './fixtures/command-tasks.js';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { parseId, SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { SqliteExtensionPreferences } from '@jobhunter/recruitment/persistence/extension-preferences';
import { firstPartySourceCatalog } from '@jobhunter/recruitment/catalog-data';
import { seedSourceCatalog } from '@jobhunter/recruitment/persistence/source-catalog-seed';
import { createLocalCliContainer } from '../src/container.js';
import { commandDatabase, seedProfile, cliFixture } from './fixtures/database.js';
import { runCli, cliExitCode } from '../src/index.js';
import { memoryIo } from './fixtures/cli.js';
import { describe, expect, it } from 'vitest';
import { command } from './fixtures/cli.js';

describe('source and task commands', () => {
  it('CLI 使用详情、探活和各平台的重试规则，拒绝停用扩展并允许断开旧连接', async () => {
    const { container, database } = await cliFixture();
    const db = database.client;
    const preferences = new SqliteExtensionPreferences(db);
    const ids = new SystemIdGenerator();
    seedSourceCatalog(db, firstPartySourceCatalog);
    const sourceId = db
      .prepare("SELECT id FROM job_sources WHERE adapter_key='tencent.intern'")
      .pluck()
      .get();
    const service = container.task;
    if (!service) throw new Error('Missing CLI task service');
    const failed = db.prepare(
      `INSERT INTO tasks(id,task_type,private_state,public_state,status,idempotency_key,available_at,created_at,finished_at)
         VALUES (?,?,?,?,'failed',?,1,1,2)`,
    );
    const detail = {
      sourceId,
      runId: ids.generate(),
      items: [
        {
          listContentHash: 'a'.repeat(64),
          adapterVersion: 'fixture',
          discovered: { externalJobId: 'job', sourceUrl: 'https://example.com/job', raw: {} },
        },
      ],
    };
    const industry = 'industry.internet-technology';
    const acquisition = { action: 'acquire', generation: 1 };
    for (const [taskType, extension, payload] of [
      ['source.job-detail', industry, detail],
      ['source.health-check', industry, { sourceId }],
      ['platform.boss', 'platform.boss', acquisition],
      ['platform.51job', 'platform.51job', acquisition],
      ['platform.liepin', 'platform.liepin', acquisition],
      ['platform.zhilian', 'platform.zhilian', acquisition],
    ] as const) {
      const id = ids.generate();
      const checkpoint = payload === detail ? { completed: [0], failures: [] } : null;
      failed.run(id, taskType, JSON.stringify(payload), JSON.stringify(checkpoint), id);
      preferences.set(extension, false, () => undefined);
      await expect(service.retry(id)).rejects.toThrow('扩展已禁用');
      expect(service.get(id)).toMatchObject({ status: 'failed', result: checkpoint });
      preferences.set(extension, true, () => undefined);
      await expect(service.retry(id)).resolves.toMatchObject({
        kind: 'enqueued',
        task: { id, status: 'pending', payload: checkpoint ? { completed: [0] } : payload },
      });
    }
    preferences.set('platform.boss', false, () => undefined);
    const id = ids.generate();
    failed.run(
      id,
      'platform.boss',
      JSON.stringify({ action: 'disconnect', generation: 1 }),
      null,
      id,
    );
    await expect(service.retry(id)).resolves.toMatchObject({ kind: 'enqueued' });
  });

  it.each([
    { status: 'succeeded', exitCode: cliExitCode.partial },
    { status: 'failed', exitCode: cliExitCode.taskFailed },
  ] as const)('maps source sync $status to $exitCode', async ({ status, exitCode }) => {
    const { client, dataRoot } = await commandDatabase();
    seedProfile(client);
    client.exec(
      "UPDATE job_sources SET health_status='degraded' WHERE adapter_key='tencent.intern'",
    );
    const bootstrap = resolveBootstrapConfig({ cli: { dataRoot }, environment: {}, cwd: dataRoot });
    const container = createLocalCliContainer(resolveAppConfig({ bootstrap, environment: {} }));
    if (!container.source) throw new Error('Missing CLI source service');
    const output = memoryIo();
    // 保留真实入队，手动给等待端返回最终状态，绝不连接官网。
    const source = {
      ...container.source,
      wait: (id: string): Promise<TaskRecord> => {
        const task = container.task?.get(id);
        if (!task) throw new Error('Task did not enqueue');
        return Promise.resolve({ ...task, status });
      },
    };
    expect(
      await runCli({
        argv: ['--json', 'source', 'sync', 'tencent-intern', '--wait'],
        container: { ...container, source },
        io: output.io,
      }),
    ).toBe(exitCode);
    if (status === 'succeeded')
      expect(JSON.parse(output.stdout.join(''))).toMatchObject({ ok: true });
  });
  it('lists sources and manages a queued source synchronization', async () => {
    const { client, dataRoot } = await commandDatabase();
    seedProfile(client);
    const listed = await command(dataRoot, ['source', 'list']);
    expect(listed.exitCode).toBe(0);
    const synchronized = await command(dataRoot, ['source', 'sync', 'tencent-intern']);
    expect(synchronized.exitCode).toBe(0);
    const taskId = (
      synchronized.body as { data: { tasks: readonly { id: string; status: string }[] } }
    ).data.tasks[0]?.id;
    expect(taskId).toMatch(/^[0-9a-f-]{36}$/u);

    const tasks = await command(dataRoot, ['task', 'list', '--status', 'pending']);
    expect(tasks.body).toMatchObject({ ok: true });
    const pendingTasks = (tasks.body as { data?: { tasks?: readonly { id: string }[] } }).data
      ?.tasks;
    expect(pendingTasks?.some((task) => task.id === taskId)).toBe(true);
    expect((await command(dataRoot, ['task', 'show', taskId ?? 'missing'])).exitCode).toBe(0);
    expect((await command(dataRoot, ['task', 'cancel', taskId ?? 'missing'])).body).toMatchObject({
      ok: true,
      data: { kind: 'cancelled' },
    });
  }, 90_000);

  it('retries research tasks through the CLI unavailable handler registration', async () => {
    const database = await commandDatabase();
    const { dataRoot } = database;
    const taskId = parseId('018f0000-0000-7000-8000-00000000c201', 'Task');
    const requestId = '018f0000-0000-7000-8000-00000000c202';
    new SqliteTaskRepository(database.client).enqueue({
      id: taskId,
      taskType: 'interview.experience-research.execute',
      payload: {
        requestId,
        requestFingerprint: 'b'.repeat(64),
        expectedRevision: 0,
        executorKey: 'codex-local',
      },
      priority: 0,
      idempotencyKey: 'cli-research-retry-fixture',
      concurrencyKey: `experience-research:${requestId}`,
      availableAt: utcInstant(1),
      createdAt: utcInstant(1),
    });
    database.client
      .prepare(
        `UPDATE tasks SET status = 'failed', attempt_count = 2, finished_at = 2,
             error_category = 'invalid_config', error_summary = 'fixture failure'
             WHERE id = ?`,
      )
      .run(taskId);
    database.client
      .prepare(
        `INSERT INTO files
             (id, kind, name, state, revision, properties_json, created_at, updated_at)
             VALUES (?, 'interview_research', ?, 'stored', 0, '{}', 1, 1),
                    (?, 'interview_research', ?, 'stored', 0, '{}', 1, 1)`,
      )
      .run(
        '018f0000-0000-7000-8000-00000000c203',
        'prompt.md',
        '018f0000-0000-7000-8000-00000000c204',
        'schema.json',
      );
    database.client
      .prepare(
        `INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,available_at,created_at)
VALUES (?, 'interview.experience-research',json_object('research',json_object(
'request_fingerprint',?,'prompt_hash',?,'prompt_file_id',?,'schema_file_id',?,'current_task_id',?,'state','ready','revision',0)),
'pending','cli-research-parent',253402300799000,1)`,
      )
      .run(
        requestId,
        'b'.repeat(64),
        'c'.repeat(64),
        '018f0000-0000-7000-8000-00000000c203',
        '018f0000-0000-7000-8000-00000000c204',
        taskId,
      );
    const retried = await command(dataRoot, ['task', 'retry', taskId]);
    expect(retried).toMatchObject({
      exitCode: 0,
      body: {
        ok: true,
        data: {
          task: {
            id: taskId,
            status: 'succeeded',
            taskType: 'interview.experience-research.execute',
          },
        },
      },
    });
    expect(
      database.client
        .prepare(
          "SELECT json_extract(private_state,'$.research.current_task_id') FROM tasks WHERE id=?",
        )
        .pluck()
        .get(requestId),
    ).toBe(taskId);
  }, 90_000);
});

it('CLI 读取来源时保留手动停用的实习渠道', async () => {
  const { container, database } = await cliFixture();
  seedSourceCatalog(database.client, firstPartySourceCatalog, { now: 1 });
  const channelId = parseId('018f0000-0000-7000-8200-000000010101', 'SourceChannel');
  // CLI 可直接打开原数据库，未必经过新版 Web 或 Worker 的目录初始化。
  database.client.exec(
    "UPDATE application_settings SET updated_at = 2 WHERE key = 'sources.activeChannel'",
  );
  database.client
    .prepare('UPDATE source_channels SET enabled = 0, updated_at = 3 WHERE id = ?')
    .run(channelId);
  expect(container.source?.list().find((item) => item.id === channelId)).toMatchObject({
    slug: 'tencent-intern',
    enabled: false,
    effectiveEnabled: false,
    sources: [{ enabled: true, effectiveEnabled: false }],
  });
});
