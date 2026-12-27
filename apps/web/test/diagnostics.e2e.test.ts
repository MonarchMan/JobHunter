import { webFixture } from './fixtures/web.js';
import { parseId } from '@jobhunter/common/domain';
import type { WebTask } from '@jobhunter/recruitment/contracts/web';
import type { MailboxSettingsView } from '@jobhunter/recruitment/mail-application';
import { describe, expect, it } from 'vitest';

import { readDiagnostics } from '../src/server/task-list-page.js';
import { taskTimeRange } from '../src/server/task-time-range.js';
const failedTaskId = '018f0000-0000-7000-8000-000000000701';
const pendingTaskId = '018f0000-0000-7000-8000-000000000702';
const agentRunId = '018f0000-0000-7000-8000-000000000703';
const batchTaskId = '018f0000-0000-7000-8000-000000000705';
/** 构造带重试、取消、批次和 Agent 运行信息的诊断数据。 */
function seedDiagnostics(root: Awaited<ReturnType<typeof webFixture>>): void {
  const check = JSON.stringify({ sourceId: '018f0000-0000-7000-8000-000000000201' });
  root.client
    .prepare(
      `INSERT INTO tasks
(id, task_type, private_state, status, idempotency_key, attempt_count, available_at,
 error_category,error_summary,created_at,started_at,finished_at)
VALUES (?, 'source.health-check',?,'failed','failed-task',3,1,'network_temporary','Connection timed out.',1,1,2),
       (?, 'source.health-check',?,'pending','pending-task',0,1,NULL,NULL,1,NULL,NULL)`,
    )
    .run(failedTaskId, check, pendingTaskId, check);
  // 批量检查点保留内部结果，但诊断列表和单条查询只允许输出汇总进度。
  root.client
    .prepare(
      `INSERT INTO tasks
      (id, task_type, private_state, public_state, status, idempotency_key,
       attempt_count, available_at, created_at, started_at)
      VALUES (?, 'match.score-batch', ?, ?, 'running', 'fixture-batch-progress', 1, 1, 1, 1)`,
    )
    .run(
      batchTaskId,
      JSON.stringify({ jobRevisionIds: ['a', 'b', 'c'] }),
      JSON.stringify({
        items: [
          { jobRevisionId: 'a', status: 'succeeded', result: { private: 'secret-result' } },
          { jobRevisionId: 'b', status: 'failed', result: null, error: 'secret-error' },
        ],
      }),
    );
  root.client
    .prepare(
      `INSERT INTO agent_runs
         (id, agent_key, definition_hash, model_config_hash, input_hash,
          cache_key, status, output_json, input_tokens, output_tokens, estimated_cost_micros,
          cost_currency, pricing_version, started_at, finished_at)
         VALUES (?, 'resume-profile', 'definition-fingerprint', 'model-fingerprint',
          'private-input-hash', 'cache-key', 'succeeded', '{"private":"output"}',
          120, 45, 1234, 'USD', '2026-08', 1, 2)`,
    )
    .run(agentRunId);
  root.client
    .prepare(
      `INSERT INTO events
         (id, stream_type, stream_id, sequence_no, event_type, payload_json, occurred_at)
         VALUES ('018f0000-0000-7000-8000-000000000704', 'agent_run', ?, 1,
          'agent.tool.finished', ?, 1)`,
    )
    .run(
      agentRunId,
      JSON.stringify({
        toolKey: 'resume.read',
        inputSummary: { private: 'input' },
        outputSummary: { private: 'output' },
        status: 'succeeded',
        durationMs: 25,
        errorSummary: null,
      }),
    );
}
describe('Web diagnostics', () => {
  it('在分页前按任务分组和连写关联词搜索，且批次关联不能串配', async () => {
    const root = await webFixture();
    root.open().close();
    const taskIds = [710, 711, 712, 713, 714, 715, 716, 717, 718].map(
      (suffix) => `018f0000-0000-7000-8000-${String(suffix).padStart(12, '0')}`,
    );
    const jobId = '018f0000-0000-7000-8000-000000000621';
    const contentId = '018f0000-0000-7000-8000-000000000622';

    const source = root.client
      .prepare(
        `SELECT source.id FROM job_sources source
          JOIN source_channels channel ON channel.id = source.channel_id
          JOIN companies company ON company.id = source.company_id
          WHERE company.slug = ? AND channel.channel = ? ORDER BY source.id LIMIT 1`,
      )
      .pluck();
    const tencentCampus = source.get('tencent', 'campus') as string;
    const tencentIntern = source.get('tencent', 'intern') as string;
    const otherCampus = source.get('xiaomi', 'campus') as string;
    const insert = root.client.prepare(`INSERT INTO tasks
          (id, task_type, private_state, status, idempotency_key, available_at, created_at, started_at, finished_at)
          VALUES (?, ?, ?, ?, ?, 1, ?, 1, 2)`);
    for (const [index, type, payload, status, created] of [
      [0, 'source.sync', { sourceId: tencentCampus, trigger: 'manual' }, 'failed', 200],
      [
        1,
        'source.sync',
        { sourceIds: [otherCampus, tencentCampus], trigger: 'manual' },
        'failed',
        300,
      ],
      [
        2,
        'source.sync',
        { sourceIds: [otherCampus, tencentIntern], trigger: 'manual' },
        'failed',
        400,
      ],
      [3, 'source.sync', { sourceId: otherCampus, trigger: 'manual' }, 'failed', 500],
      [
        4,
        'source.job-detail',
        { sourceId: tencentCampus, runId: taskIds[0], items: [{}] },
        'succeeded',
        600,
      ],
      [5, 'source.sync', { sourceId: tencentCampus, trigger: 'manual' }, 'failed', 100],
      [6, 'resume.export.pdf@v1', { secret: '腾讯' }, 'failed', 700],
      [7, 'platform.boss', {}, 'failed', 800],
      [8, 'match.score-job', { jobRevisionId: contentId }, 'succeeded', 900],
    ] as const) {
      insert.run(taskIds[index], type, JSON.stringify(payload), status, taskIds[index], created);
    }
    root.client
      .prepare(
        `INSERT INTO jobs
          (id, company_id, source_id, content_id, external_job_id, title, description, detail_url,
           apply_url, recruitment_category, status, content_hash, first_seen_at, last_seen_at,
           created_at, updated_at)
          SELECT ?, company_id, id, ?, 'fixture-job', '校招职位', '示例职位', 'https://example.org/job',
           'https://example.org/job', 'campus', 'active', 'fixture', 1, 1, 1, 1
          FROM job_sources WHERE id = ?`,
      )
      .run(jobId, contentId, tencentCampus);
    root.client
      .prepare(
        `INSERT INTO job_observations(job_id, observed_at, platform_task_id)
          VALUES (?, 1, ?)`,
      )
      .run(jobId, taskIds[7]);
    const container = root.open();
    const service = container.services.diagnostics;
    for (const [keyword, expected] of [
      ['腾讯', [8, 7, 4, 2, 1, 0, 5]],
      ['腾讯同步', [4, 2, 1, 0, 5]],
      ['腾讯校招同步', [4, 1, 0, 5]],
      ['校招 Tencent 同步', [4, 1, 0, 5]],
      ['BOSS直聘', [7]],
      ['腾讯校招评分', [8]],
      ['简历PDF导出', [6]],
      [taskIds[6] ?? '', [6]],
      ['文件清理不存在', []],
    ] as const) {
      expect(service.list({ taskQuery: keyword }).tasks.map((task) => task.id)).toEqual(
        expected.map((index) => taskIds[index]),
      );
    }
    for (const page of [1, 2]) {
      const result = service.list({
        taskQuery: '腾讯校招同步',
        taskGroup: 'sourcing',
        status: 'failed',
        since: 150,
        before: 600,
        taskPage: page,
        taskPageSize: 1,
      });
      expect(result.taskPagination).toMatchObject({ current: page, total: 2 });
      expect(result.tasks.map((task) => task.id)).toEqual([taskIds[2 - page]]);
    }
    expect(service.list({ taskGroup: 'files' }).tasks.map((task) => task.id)).toEqual([taskIds[6]]);
    expect(service.list({ taskGroup: 'files', taskQuery: '腾讯' }).tasks).toEqual([]);
  });
  it('在分页前按任务耗时和尝试次数排序，双向排序时缺失耗时置后', async () => {
    const root = await webFixture();
    const taskId = (index: number): string =>
      `018f0000-0000-7000-8000-${String(810 + index).padStart(12, '0')}`;

    const insert = root.client.prepare(`INSERT INTO tasks
          (id, task_type, private_state, status, idempotency_key, attempt_count,
            available_at, created_at, started_at, finished_at)
          VALUES (?, 'source.health-check', '{}', ?, ?, ?, 1, ?, ?, ?)`);
    insert.run(taskId(0), 'failed', taskId(0), 2, 1, 1, 4_001);
    insert.run(taskId(1), 'succeeded', taskId(1), 3, 2, 2, 1_002);
    insert.run(taskId(2), 'succeeded', taskId(2), 1, 2, 2, 1_002);
    insert.run(taskId(3), 'pending', taskId(3), 0, 4, null, null);
    insert.run(taskId(4), 'running', taskId(4), 4, 5, 5, null);
    const container = root.open();
    // 每页两条，跨页拼接后验证同值排序、真正的零次尝试和缺失耗时。
    for (const [field, direction, expected] of [
      ['duration', 'asc', [1, 2, 0, 4, 3]],
      ['duration', 'desc', [0, 1, 2, 4, 3]],
      ['attempts', 'asc', [3, 2, 0, 1, 4]],
      ['attempts', 'desc', [4, 1, 0, 2, 3]],
    ] as const) {
      const actual = [1, 2, 3].flatMap((page) => {
        const result = container.services.diagnostics.list({
          taskOrder: { field, direction },
          taskType: 'source.health-check',
          taskPage: page,
          taskPageSize: 2,
        });
        expect(result.taskPagination).toMatchObject({ current: page, total: 5, totalPages: 3 });
        return result.tasks.map((task) => task.id);
      });
      expect(actual).toEqual(expected.map(taskId));
    }
  });
  it('filters both lists and pagination totals with inclusive day starts and exclusive ends', async () => {
    const root = await webFixture();
    const now = Date.parse('2026-11-08T04:00:00Z');
    const midnight = Date.parse('2026-11-07T16:00:00Z');
    const day = 86_400_000;
    const times = [-30 * day, -29 * day, -6 * day, -1, 0, day - 1, day].map(
      (offset) => midnight + offset,
    );

    const task = root.client.prepare(`INSERT INTO tasks
          (id,task_type,private_state,status,idempotency_key,attempt_count,available_at,created_at)
          VALUES (?,'source.health-check','{}','pending',?,0,1,?)`);
    const agent = root.client.prepare(`INSERT INTO agent_runs
          (id,agent_key,definition_hash,model_config_hash,input_hash,cache_key,status,started_at)
          VALUES (?,'job-analysis','fixture','fixture','fixture',?,'succeeded',?)`);
    for (const [index, time] of times.entries()) {
      const id = `018f0000-0000-7000-8000-${String(index + 800).padStart(12, '0')}`;
      task.run(id, `time-task-${String(index)}`, time);
      agent.run(id, `time-agent-${String(index)}`, time);
    }
    const container = root.open();
    for (const [range, total] of [
      ['today', 2],
      ['7d', 4],
      ['30d', 5],
      ['all', 7],
    ] as const) {
      const { range: _range, ...timeFilter } = taskTimeRange(range, now);
      void _range;
      const result = container.services.diagnostics.list({
        ...timeFilter,
        pageSize: 1,
        taskPage: 99,
        agentPage: 99,
      });
      for (const pagination of [result.taskPagination, result.agentPagination])
        expect(pagination).toMatchObject({ current: total, total, totalPages: total });
      expect(result.tasks).toHaveLength(1);
      expect(result.agentRuns).toHaveLength(1);
    }
  });
  it('通过邮箱键区分脱敏相同的历史任务，断开后不再展示地址', async () => {
    const root = await webFixture();
    const container = root.open();

    // 1、两个账号的非敏感配置都只显示 f***@qq.com，历史任务不保存地址。
    const create = (address: string): Promise<MailboxSettingsView> =>
      container.services.mailboxes.createImap({
        preset: 'qq',
        address,
        password: 'synthetic-password',
        port: 993,
        tls: 'ssl',
        folders: ['INBOX'],
        initialLookbackDays: 30,
      });
    const first = await create('first@qq.com');
    const second = await create('followup@qq.com');
    expect(first.maskedAddress).toBe(second.maskedAddress);
    const insert = root.client.prepare(`INSERT INTO tasks
        (id,task_type,private_state,status,idempotency_key,attempt_count,available_at,created_at)
        VALUES (?, 'mailbox.sync@v1', json_object('mailboxKey', ?), 'pending', ?, 0, 1, ?)`);
    insert.run(pendingTaskId, first.mailboxKey, 'first', 2);
    insert.run(batchTaskId, second.mailboxKey, 'second', 1);
    // 2、地址仅在当前请求中解析，断开一个账号不会误用另一个账号的地址。
    const list = async (): Promise<WebTask[]> => {
      const { diagnostics } = await readDiagnostics(container.services, {
        range: 'all',
        type: 'mail',
      });
      return diagnostics.tasks;
    };
    expect(await list()).toMatchObject([
      { id: pendingTaskId, mailboxAddress: 'first@qq.com' },
      { id: batchTaskId, mailboxAddress: 'followup@qq.com' },
    ]);
    await container.services.mailboxes.disconnect(first.mailboxKey);
    const history = await list();
    expect(history.map((task) => task.id)).toEqual([pendingTaskId, batchTaskId]);
    expect(history[0]).not.toHaveProperty('mailboxAddress');
    expect(history[1]?.mailboxAddress).toBe('followup@qq.com');
    const records = root.client.prepare('SELECT * FROM tasks').all();
    expect(JSON.stringify(records)).not.toMatch(/@qq\.com|synthetic-password/);
  });
  it('retries mailbox synchronization with its original ID and page checkpoint', async () => {
    const root = await webFixture();

    const mailboxKey = 'fixture-mailbox';
    const completedCursors = [{ INBOX: { lastUid: 3 } }];
    root.client
      .prepare(
        `INSERT INTO tasks
             (id, task_type, private_state, public_state, status, idempotency_key, concurrency_key,
              attempt_count, available_at, created_at, started_at, finished_at, error_category)
             VALUES (?, 'mailbox.sync@v1', ?, ?, 'failed', 'fixture-mailbox-failed', ?,
                     3, 1, 1, 1, 2, 'permanent')`,
      )
      .run(
        failedTaskId,
        JSON.stringify({ mailboxKey }),
        JSON.stringify({ completedCursors }),
        `mailbox-sync:${mailboxKey}`,
      );
    const container = root.open();
    const mutation = {
      kind: 'retry' as const,
      taskId: failedTaskId,
      idempotencyToken: 'fixture-mailbox-retry',
    };
    expect(container.services.diagnostics.mutate(mutation)).toMatchObject({
      kind: 'accepted',
      task: { taskId: failedTaskId, status: 'pending', deduplicated: false },
    });
    expect(container.services.tasks.get(parseId(failedTaskId, 'Task'))).toMatchObject({
      payload: { mailboxKey, resume: { completedCursors } },
      errorCategory: null,
      attemptCount: 3,
    });
    expect(container.services.diagnostics.mutate(mutation)).toMatchObject({
      kind: 'accepted',
      task: { taskId: failedTaskId, deduplicated: true },
    });
  });
  it('redacts private data and supports idempotent retry and cancellation', async () => {
    const root = await webFixture();
    seedDiagnostics(root);
    const container = root.open();
    const diagnostics = container.services.diagnostics.list();
    expect(diagnostics.tasks).toHaveLength(3);
    const detail = container.services.diagnostics.getTask(batchTaskId);
    for (const task of [diagnostics.tasks.find((item) => item.id === batchTaskId), detail]) {
      expect(task?.batchProgress).toEqual({ total: 3, processed: 2 });
    }
    expect(JSON.stringify([diagnostics, detail])).not.toContain('secret-');
    expect(JSON.stringify(diagnostics)).not.toContain('018f0000-0000-7000-8000-000000000201');
    expect(diagnostics.agentRuns).toMatchObject([
      {
        id: agentRunId,
        agentKey: 'resume-profile',
        definitionHash: 'definition-fingerprint',
        inputTokens: 120,
        outputTokens: 45,
        estimatedCostMicros: 1234,
      },
    ]);
    const run = container.services.diagnostics.getAgentRun(agentRunId);
    expect(run).toMatchObject({
      toolCalls: [{ toolKey: 'resume.read', status: 'succeeded', durationMs: 25 }],
    });
    expect(JSON.stringify(run)).not.toContain('private');
    const retry = {
      kind: 'retry' as const,
      taskId: failedTaskId,
      idempotencyToken: 'retry-request-token',
    };
    const first = container.services.diagnostics.mutate(retry);
    const second = container.services.diagnostics.mutate(retry);
    expect(first).toMatchObject({ kind: 'accepted', task: { deduplicated: false } });
    expect(second).toMatchObject({
      kind: 'accepted',
      task: {
        taskId: first.kind === 'accepted' ? first.task.taskId : '',
        deduplicated: true,
      },
    });
    const cancelled = container.services.diagnostics.mutate({
      kind: 'cancel',
      taskId: pendingTaskId,
    });
    expect(cancelled).toMatchObject({ kind: 'task', task: { status: 'cancelled' } });
  });
  it('shows source ownership and the latest synchronization attempt statistics', async () => {
    const root = await webFixture();
    const taskId = '018f0000-0000-7000-8000-000000000711';
    const sourceId = '018f0000-0000-7000-8000-000000000205';
    const scans = {
      [sourceId]: {
        status: 'succeeded',
        coverage: 'complete',
        stats: {
          discovered: 8,
          created: 1,
          revised: 2,
          filtered: 1,
          unchanged: 4,
          isolated: 0,
          restored: 0,
          staled: 0,
          closed: 0,
        },
      },
    };
    const { diagnostics } = root.open().services;
    const { client } = root;
    client
      .prepare(
        `INSERT INTO tasks
             (id, task_type, private_state, status, priority, idempotency_key, concurrency_key,
              attempt_count, available_at, created_at, started_at, finished_at)
             VALUES (?, 'source.sync', ?, 'succeeded', 0, 'sync-detail-task', ?, 2, 100, 100, 200, 500)`,
      )
      .run(taskId, JSON.stringify({ sourceId, trigger: 'schedule' }), `source-sync:${sourceId}`);
    const save = client.prepare('UPDATE tasks SET public_state=? WHERE id=?');
    save.run(JSON.stringify({ scans }), taskId);
    const readBoth = (): ReturnType<typeof diagnostics.getTask> => {
      const detail = diagnostics.getTask(taskId);
      expect(diagnostics.list().tasks.find((task) => task.id === taskId)).toEqual(detail);
      return detail;
    };
    expect(readBoth()?.sourceSync).toMatchObject({
      companyName: '拼多多',
      channel: 'intern',
      trigger: 'schedule',
      run: {
        id: taskId,
        status: 'succeeded',
        coverage: 'complete',
        stats: { discovered: 8, created: 1, revised: 2, filtered: 1 },
      },
    });
    expect(JSON.stringify(diagnostics.getTask(taskId))).not.toContain(sourceId);
    // 即使当前页只有一条同步任务，列表也不复制逐项评分，详情仍能读取原始进度。
    const scoring = {
      items: [{ jobId: 'scored-job', status: 'succeeded', result: null, error: null }],
      degraded: 0,
    };
    save.run(JSON.stringify({ scans, scoring }), taskId);
    expect(diagnostics.getTask(taskId)?.syncScoring).toEqual(scoring);
    expect(diagnostics.list({ taskPageSize: 1 }).tasks[0]).toMatchObject({
      id: taskId,
      syncScoring: null,
    });
    client
      .prepare(
        "UPDATE tasks SET status='failed', error_category='internal', error_summary='Sync pipeline failed.' WHERE id=?",
      )
      .run(taskId);
    expect(
      diagnostics.mutate({
        kind: 'retry',
        taskId,
        idempotencyToken: 'sync-detail-retry',
      }),
    ).toMatchObject({ kind: 'accepted', task: { status: 'pending' } });
    const cleared = {
      errorSummary: null,
      errorCategory: null,
      finishedAt: null,
      syncScoring: null,
      sourceSync: { run: null },
    };
    expect(readBoth()).toMatchObject({ ...cleared, status: 'pending', startedAt: null });
    client
      .prepare("UPDATE tasks SET status='running', started_at=600, attempt_count=3 WHERE id=?")
      .run(taskId);
    expect(readBoth()).toMatchObject({ ...cleared, status: 'running' });
    client.prepare("UPDATE tasks SET status='succeeded', finished_at=800 WHERE id=?").run(taskId);
    expect(readBoth()?.sourceSync?.run).toBeNull();
    // 终态可以明确引用续跑确认的旧业务结果，不必为展示统计重抓官网。
    save.run(JSON.stringify({ scans }), taskId);
    expect(readBoth()?.sourceSync?.run).toMatchObject({ id: taskId, errorSummary: null });
    // 完整扫描的单项隔离、仅父任务有诊断、无诊断三种结果均应落入互斥的筛选。
    const expectWarningFilter = (warning: boolean): void => {
      for (const status of ['warning', 'succeeded'] as const) {
        const ids = diagnostics.list({ status }).tasks.map((task) => task.id);
        expect(ids.includes(taskId)).toBe(status === 'warning' ? warning : !warning);
      }
    };
    for (const [category, summary] of [
      ['isolated_items', 'One or more jobs were isolated.'],
      [null, '任务完成时有异常'],
      [null, null],
    ] as const) {
      client
        .prepare('UPDATE tasks SET error_category=?,error_summary=? WHERE id=?')
        .run(category, summary, taskId);
      expectWarningFilter(summary !== null);
    }
    const failed = { ...scans[sourceId], status: 'failed', errorSummary: 'Sync pipeline failed.' };
    save.run(JSON.stringify({ scans: { [sourceId]: failed } }), taskId);
    expect(readBoth()?.sourceSync?.run).toMatchObject({
      id: taskId,
      errorSummary: failed.errorSummary,
    });
    expectWarningFilter(true);
  });
  it('按真实详情任务的创建时间和状态分页', async () => {
    const root = await webFixture();
    root.open().close();

    const { seedTaskDetailBatches } = await import('./fixtures/task-detail-batches.js');
    seedTaskDetailBatches(root.client, '018f0000-0000-7000-8000-000000000212');
    const container = root.open();
    const service = container.services.diagnostics;
    const filter = { taskType: 'source.job-detail', status: 'failed' as const };
    expect(service.list(filter).taskPagination.total).toBe(2);
    expect(
      service
        .list({ ...filter, since: 2, before: 27 })
        .tasks.map((t) => t.jobDetailBatch?.counts.total),
    ).toEqual([2]);
    expect(service.list({ ...filter, status: 'cancelled' }).tasks).toEqual([]);
  });
});
