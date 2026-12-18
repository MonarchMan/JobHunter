import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { parseId } from '@jobhunter/common/domain';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { describe, expect, it } from 'vitest';
import { createLocalWebContainer } from '../src/server/container.js';
import { labelAgentErrorCategory, labelAgentKey } from '../app/components/status-labels.js';
import { taskTimeRange } from '../src/server/task-time-range.js';

describe('Agent 诊断展示标签', () => {
  it('将已知及未知 Agent 名称和错误分类转换为中文', () => {
    expect(labelAgentKey('recruitment-mail.classify')).toBe('招聘邮件分析');
    expect(labelAgentKey('interview.community-research-configured-model')).toBe('面经研究');
    expect(labelAgentKey('future.agent')).toBe('未知');
    expect(labelAgentErrorCategory('unknown')).toBe('未知错误');
    expect(labelAgentErrorCategory('future_error')).toBe('其他错误');
  });
});

const failedTaskId = '018f0000-0000-7000-8000-000000000701';
const pendingTaskId = '018f0000-0000-7000-8000-000000000702';
const agentRunId = '018f0000-0000-7000-8000-000000000703';
const batchTaskId = '018f0000-0000-7000-8000-000000000705';

/** 构造测试输入或执行断言的辅助逻辑。 */
function seedDiagnostics(dataRoot: string): void {
  const database = openSqliteDatabase({ dataRoot });
  try {
    const insertTask = database.client.prepare(
      `INSERT INTO tasks
       (id, task_type, private_state, status, priority, idempotency_key, concurrency_key,
        attempt_count, available_at,
        error_category, error_summary, created_at, started_at, finished_at)
       VALUES (?, 'source.health-check', ?, ?, 0, ?, NULL, ?, 1, ?, ?, 1, ?, ?)`,
    );
    insertTask.run(
      failedTaskId,
      '{"sourceId":"018f0000-0000-7000-8000-000000000201"}',
      'failed',
      'failed-task',
      3,
      'network_temporary',
      'Connection timed out.',
      1,
      2,
    );
    insertTask.run(
      pendingTaskId,
      '{"sourceId":"018f0000-0000-7000-8000-000000000201"}',
      'pending',
      'pending-task',
      0,
      null,
      null,
      null,
      null,
    );
    // 批量检查点保留内部结果，但诊断列表和单条查询只允许输出汇总进度。
    database.client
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
    database.client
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
    database.client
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
  } finally {
    database.close();
  }
}

describe('Web diagnostics', () => {
  it('在分页前按任务分组和连写关联词搜索，且批次关联不能串配', async () => {
    const root = await createTemporaryDataRoot('jobhunter-task-search-');
    try {
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const config = resolveAppConfig({ bootstrap, environment: {} });
      createLocalWebContainer(config).close();
      const taskIds = [710, 711, 712, 713, 714, 715, 716, 717, 718].map(
        (suffix) => `018f0000-0000-7000-8000-${String(suffix).padStart(12, '0')}`,
      );
      const jobId = '018f0000-0000-7000-8000-000000000621';
      const contentId = '018f0000-0000-7000-8000-000000000622';
      const database = openSqliteDatabase({ dataRoot: root.path });
      try {
        const source = database.client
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
        expect([tencentCampus, tencentIntern, otherCampus]).toEqual([
          expect.any(String),
          expect.any(String),
          expect.any(String),
        ]);
        const insert = database.client.prepare(`INSERT INTO tasks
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
          insert.run(
            taskIds[index],
            type,
            JSON.stringify(payload),
            status,
            taskIds[index],
            created,
          );
        }
        database.client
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
        database.client
          .prepare(
            `INSERT INTO job_observations(job_id, observed_at, platform_task_id)
          VALUES (?, 1, ?)`,
          )
          .run(jobId, taskIds[7]);
      } finally {
        database.close();
      }

      const container = createLocalWebContainer(config);
      try {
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
        expect(service.list({ taskGroup: 'files' }).tasks.map((task) => task.id)).toEqual([
          taskIds[6],
        ]);
        expect(service.list({ taskGroup: 'files', taskQuery: '腾讯' }).tasks).toEqual([]);
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('在分页前按任务耗时和尝试次数排序，双向排序时缺失耗时置后', async () => {
    const root = await createTemporaryDataRoot('jobhunter-task-order-');
    try {
      const taskId = (index: number): string =>
        `018f0000-0000-7000-8000-${String(810 + index).padStart(12, '0')}`;
      const database = openSqliteDatabase({ dataRoot: root.path });
      try {
        const insert = database.client.prepare(`INSERT INTO tasks
          (id, task_type, private_state, status, idempotency_key, attempt_count,
            available_at, created_at, started_at, finished_at)
          VALUES (?, 'source.health-check', '{}', ?, ?, ?, 1, ?, ?, ?)`);
        insert.run(taskId(0), 'failed', taskId(0), 2, 1, 1, 4_001);
        insert.run(taskId(1), 'succeeded', taskId(1), 3, 2, 2, 1_002);
        insert.run(taskId(2), 'succeeded', taskId(2), 1, 2, 2, 1_002);
        insert.run(taskId(3), 'pending', taskId(3), 0, 4, null, null);
        insert.run(taskId(4), 'running', taskId(4), 4, 5, 5, null);
      } finally {
        database.close();
      }
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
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
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('filters both lists and pagination totals with inclusive day starts and exclusive ends', async () => {
    const root = await createTemporaryDataRoot('jobhunter-diagnostics-time-');
    try {
      const now = Date.parse('2026-11-08T04:00:00Z');
      const midnight = Date.parse('2026-11-07T16:00:00Z');
      const day = 86_400_000;
      const times = [
        midnight - 30 * day,
        midnight - 29 * day,
        midnight - 6 * day,
        midnight - 1,
        midnight,
        midnight + day - 1,
        midnight + day,
      ];
      const database = openSqliteDatabase({ dataRoot: root.path });
      try {
        const task = database.client.prepare(`INSERT INTO tasks
          (id,task_type,private_state,status,idempotency_key,attempt_count,available_at,created_at)
          VALUES (?,'source.health-check','{}','pending',?,0,1,?)`);
        const agent = database.client.prepare(`INSERT INTO agent_runs
          (id,agent_key,definition_hash,model_config_hash,input_hash,cache_key,status,started_at)
          VALUES (?,'job-analysis','fixture','fixture','fixture',?,'succeeded',?)`);
        for (const [index, time] of times.entries()) {
          const id = `018f0000-0000-7000-8000-${String(index + 800).padStart(12, '0')}`;
          task.run(id, `time-task-${String(index)}`, time);
          agent.run(id, `time-agent-${String(index)}`, time);
        }
      } finally {
        database.close();
      }
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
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
          expect(result.taskPagination).toMatchObject({ current: total, total, totalPages: total });
          expect(result.agentPagination).toMatchObject({
            current: total,
            total,
            totalPages: total,
          });
          expect(result.tasks).toHaveLength(1);
          expect(result.agentRuns).toHaveLength(1);
        }
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('retries mailbox synchronization with its original ID and page checkpoint', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-mailbox-retry-');
    try {
      const database = openSqliteDatabase({ dataRoot: root.path });
      const mailboxKey = 'fixture-mailbox';
      const completedCursors = [{ INBOX: { lastUid: 3 } }];
      try {
        database.client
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
      } finally {
        database.close();
      }
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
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
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('redacts private data and supports idempotent retry and cancellation', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-diagnostics-');
    try {
      seedDiagnostics(root.path);
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }));
      try {
        const diagnostics = container.services.diagnostics.list();
        expect(diagnostics.tasks).toHaveLength(3);
        expect(diagnostics.tasks.find((task) => task.id === batchTaskId)?.batchProgress).toEqual({
          total: 3,
          processed: 2,
        });
        expect(container.services.diagnostics.getTask(batchTaskId)?.batchProgress).toEqual({
          total: 3,
          processed: 2,
        });
        expect(JSON.stringify(diagnostics)).not.toContain('secret-');
        expect(JSON.stringify(container.services.diagnostics.getTask(batchTaskId))).not.toContain(
          'secret-',
        );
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
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('shows source ownership and the latest synchronization attempt statistics', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-sync-task-detail-');
    try {
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const config = resolveAppConfig({ bootstrap, environment: {} });
      createLocalWebContainer(config).close();
      const taskId = '018f0000-0000-7000-8000-000000000711';
      const sourceId = '018f0000-0000-7000-8000-000000000205';
      const stats = (discovered: number): string =>
        JSON.stringify({
          discovered,
          created: 1,
          revised: 2,
          filtered: 1,
          unchanged: discovered - 4,
          isolated: 0,
          restored: 0,
          staled: 0,
          closed: 0,
        });
      const database = openSqliteDatabase({ dataRoot: root.path });
      try {
        database.client
          .prepare(
            `INSERT INTO tasks
             (id, task_type, private_state, status, priority, idempotency_key, concurrency_key,
              attempt_count, available_at, created_at, started_at, finished_at)
             VALUES (?, 'source.sync', ?, 'succeeded', 0, 'sync-detail-task', ?, 2, 100, 100, 200, 500)`,
          )
          .run(
            taskId,
            JSON.stringify({ sourceId, trigger: 'schedule' }),
            `source-sync:${sourceId}`,
          );
        database.client.prepare('UPDATE tasks SET public_state=? WHERE id=?').run(
          JSON.stringify({
            scans: {
              [sourceId]: {
                status: 'succeeded',
                coverage: 'complete',
                stats: JSON.parse(stats(8)) as unknown,
              },
            },
          }),
          taskId,
        );
      } finally {
        database.close();
      }

      const container = createLocalWebContainer(config);
      try {
        expect(container.services.diagnostics.getTask(taskId)?.sourceSync).toMatchObject({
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
        expect(
          container.services.diagnostics.list().tasks.find((task) => task.id === taskId),
        ).toEqual(container.services.diagnostics.getTask(taskId));
        expect(JSON.stringify(container.services.diagnostics.getTask(taskId))).not.toContain(
          sourceId,
        );

        // 点击重试后父任务 ID 不变；上次已关联的失败扫描不能进入本次列表或详情。
        const handle = openSqliteDatabase({ dataRoot: root.path });
        try {
          const committedRunId = taskId;
          const scans = {
            [sourceId]: {
              status: 'succeeded',
              coverage: 'complete',
              stats: JSON.parse(stats(8)) as unknown,
            },
          };
          // 即使当前页只有一条同步任务，列表也不复制逐项评分，详情仍能读取原始进度。
          const scoring = {
            items: [{ jobId: 'scored-job', status: 'succeeded', result: null, error: null }],
            degraded: 0,
          };
          handle.client
            .prepare('UPDATE tasks SET public_state=? WHERE id=?')
            .run(JSON.stringify({ scans, scoring }), taskId);
          expect(container.services.diagnostics.getTask(taskId)?.syncScoring).toEqual(scoring);
          expect(container.services.diagnostics.list({ taskPageSize: 1 }).tasks[0]).toMatchObject({
            id: taskId,
            syncScoring: null,
          });
          handle.client
            .prepare(
              "UPDATE tasks SET status='failed', error_category='internal', error_summary='Sync pipeline failed.' WHERE id=?",
            )
            .run(taskId);
          expect(
            container.services.diagnostics.mutate({
              kind: 'retry',
              taskId,
              idempotencyToken: 'sync-detail-retry',
            }),
          ).toMatchObject({ kind: 'accepted', task: { status: 'pending' } });
          const readBoth = (): ReturnType<typeof container.services.diagnostics.getTask> => {
            const detail = container.services.diagnostics.getTask(taskId);
            expect(
              container.services.diagnostics.list().tasks.find((task) => task.id === taskId),
            ).toEqual(detail);
            return detail;
          };
          expect(readBoth()).toMatchObject({
            status: 'pending',
            errorSummary: null,
            errorCategory: null,
            startedAt: null,
            finishedAt: null,
            syncScoring: null,
            sourceSync: { run: null },
          });
          handle.client
            .prepare(
              "UPDATE tasks SET status='running', started_at=600, attempt_count=3 WHERE id=?",
            )
            .run(taskId);
          expect(readBoth()).toMatchObject({
            status: 'running',
            errorSummary: null,
            errorCategory: null,
            finishedAt: null,
            syncScoring: null,
            sourceSync: { run: null },
          });

          handle.client
            .prepare("UPDATE tasks SET status='succeeded', finished_at=800 WHERE id=?")
            .run(taskId);
          expect(readBoth()?.sourceSync?.run).toBeNull();
          expect(
            container.services.diagnostics
              .list({ status: 'warning' })
              .tasks.some((task) => task.id === taskId),
          ).toBe(false);
          // 终态可以明确引用续跑确认的旧业务结果，不必为展示统计重抓官网。
          handle.client
            .prepare('UPDATE tasks SET public_state=? WHERE id=?')
            .run(JSON.stringify({ scans }), taskId);
          expect(readBoth()?.sourceSync?.run).toMatchObject({
            id: committedRunId,
            errorSummary: null,
          });
          // 完整扫描的单项隔离、仅父任务有诊断、无诊断三种结果均应落入互斥的筛选。
          const expectWarningFilter = (warning: boolean): void => {
            for (const status of ['warning', 'succeeded'] as const) {
              const ids = container.services.diagnostics
                .list({ status })
                .tasks.map((task) => task.id);
              expect(ids.includes(taskId)).toBe(status === 'warning' ? warning : !warning);
            }
          };
          handle.client
            .prepare(
              "UPDATE tasks SET error_category='isolated_items', error_summary='One or more jobs were isolated.' WHERE id=?",
            )
            .run(committedRunId);
          expectWarningFilter(true);
          handle.client
            .prepare('UPDATE tasks SET error_category=NULL, error_summary=NULL WHERE id=?')
            .run(committedRunId);
          handle.client
            .prepare("UPDATE tasks SET error_summary='任务完成时有异常' WHERE id=?")
            .run(taskId);
          expectWarningFilter(true);
          handle.client.prepare('UPDATE tasks SET error_summary=NULL WHERE id=?').run(taskId);
          expectWarningFilter(false);
          // 本轮真实失败不会被隐藏；详情、列表和警告筛选使用同一选择条件。
          handle.client.prepare('UPDATE tasks SET public_state=? WHERE id=?').run(
            JSON.stringify({
              scans: {
                [sourceId]: {
                  ...scans[sourceId],
                  status: 'failed',
                  errorSummary: 'Sync pipeline failed.',
                },
              },
            }),
            taskId,
          );
          expect(readBoth()?.sourceSync?.run).toMatchObject({
            id: taskId,
            errorSummary: 'Sync pipeline failed.',
          });
          expect(
            container.services.diagnostics
              .list({ status: 'warning' })
              .tasks.some((task) => task.id === taskId),
          ).toBe(true);
          expect(
            container.services.diagnostics
              .list({ status: 'succeeded' })
              .tasks.some((task) => task.id === taskId),
          ).toBe(false);
        } finally {
          handle.close();
        }
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('按真实详情任务的创建时间和状态分页', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-detail-batches-');
    try {
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const config = resolveAppConfig({ bootstrap, environment: {} });
      createLocalWebContainer(config).close();
      const database = openSqliteDatabase({ dataRoot: root.path });
      try {
        const { seedTaskDetailBatches } = await import('./fixtures/task-detail-batches.js');
        seedTaskDetailBatches(database.client, '018f0000-0000-7000-8000-000000000212');
      } finally {
        database.close();
      }
      const container = createLocalWebContainer(config);
      try {
        const service = container.services.diagnostics;
        const filter = { taskType: 'source.job-detail', status: 'failed' as const };
        expect(service.list(filter).taskPagination.total).toBe(2);
        expect(
          service
            .list({ ...filter, since: 2, before: 27 })
            .tasks.map((t) => t.jobDetailBatch?.counts.total),
        ).toEqual([2]);
        expect(service.list({ ...filter, status: 'cancelled' }).tasks).toEqual([]);
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });
});
