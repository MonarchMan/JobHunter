import { scanTaskProjection } from './scan-task-sql.js';
import { taskJobIdsSql } from './task-job-ids-sql.js';
import { taskStatusPredicate } from './task-diagnostic-sql.js';
import { boundTaskSearchNames, taskSearchCondition, taskSearchTerms } from './task-search-sql.js';
import { taskGroupMembers, taskSearchMaxLength } from '../contracts/task-presentation.js';
import { presentBatchProgress } from '../diagnostics/task-progress.js';
import {
  describePlatformFailure,
  platformProgressSchema,
} from '../platform/application/platform-progress.js';
import {
  webAgentRunDetailSchema,
  webTaskSchema,
  type WebTask,
  webAgentRunSummarySchema,
  webSourceSyncTaskDetailSchema,
  type WebAgentRunDetail,
  type WebAgentRunSummary,
  type WebSourceSyncTaskDetail,
} from '@jobhunter/recruitment/contracts/web';
import type {
  WebDiagnosticsRepository,
  WebTaskListEntry,
} from '../diagnostics/web-diagnostics-service.js';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { SqliteModelRequestRepository } from '@jobhunter/common/persistence/model-request-repository';

/** 数据库查询结果对应的行结构。 */
interface AgentRunRow {
  readonly id: string;
  readonly agent_key: string;
  readonly definition_hash: string;
  readonly model_config_hash: string;
  readonly status: WebAgentRunSummary['status'];
  readonly error_category: string | null;
  readonly error_summary: string | null;
  readonly input_tokens: number | null;
  readonly output_tokens: number | null;
  readonly estimated_cost_micros: number | null;
  readonly cost_currency: string | null;
  readonly pricing_version: string | null;
  readonly has_unpriced_requests: number | null;
  readonly known_cost_micros: number | null;
  readonly started_at: number;
  readonly finished_at: number | null;
}

/** 数据库查询结果对应的行结构。 */
interface ToolCallRow {
  readonly sequence_no: number;
  readonly tool_key: string;
  readonly status: 'running' | 'succeeded' | 'failed' | 'cancelled';
  readonly duration_ms: number | null;
  readonly error_summary: string | null;
}

const columns = `id, agent_key, definition_hash, model_config_hash, status,
  error_category, error_summary, input_tokens, output_tokens, estimated_cost_micros,
  cost_currency, pricing_version, started_at, finished_at,
  CASE WHEN EXISTS(SELECT 1 FROM model_requests r WHERE r.agent_run_id = agent_runs.id)
  THEN EXISTS(SELECT 1 FROM model_requests r WHERE r.agent_run_id = agent_runs.id
    AND r.state = 'completed' AND r.precision = 'unpriced'
    AND (r.input_tokens > 0 OR r.output_tokens > 0 OR r.cache_read_tokens > 0 OR r.cache_write_tokens > 0))
  END AS has_unpriced_requests,
  (SELECT CASE WHEN COUNT(*) = COUNT(CASE WHEN r.currency = agent_runs.cost_currency THEN 1 END)
    THEN SUM(r.total_cost_micros) END FROM model_requests r WHERE r.agent_run_id = agent_runs.id
    AND r.state = 'completed' AND r.total_cost_micros IS NOT NULL) AS known_cost_micros`;

/** 页内键与总数同一读快照。 */
type TaskListQuery = Parameters<WebDiagnosticsRepository['listTaskEntries']>[0];

/** 执行数据库结果的解析、转换或持久化辅助逻辑。 */
function summary(
  row: AgentRunRow,
  billingCalls?: NonNullable<WebAgentRunSummary['billingCalls']>,
): WebAgentRunSummary {
  return webAgentRunSummarySchema.parse({
    id: row.id,
    agentKey: row.agent_key,
    definitionHash: row.definition_hash,
    modelConfigHash: row.model_config_hash,
    status: row.status,
    errorCategory: row.error_category,
    errorSummary: row.error_summary,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    estimatedCostMicros: row.estimated_cost_micros,
    costCurrency: row.cost_currency,
    pricingVersion: row.pricing_version,
    ...(row.has_unpriced_requests === null
      ? {}
      : { hasUnpricedRequests: row.has_unpriced_requests === 1 }),
    knownCostMicros: row.known_cost_micros,
    billingCalls: billingCalls ?? null,
    ...(billingCalls
      ? { requestIds: billingCalls.flatMap((call) => (call.requestId ? [call.requestId] : [])) }
      : {}),
    startedAt: new Date(row.started_at).toISOString(),
    finishedAt: row.finished_at === null ? null : new Date(row.finished_at).toISOString(),
  });
}

/** 为 Web 诊断页提供任务、Agent 运行和工具调用只读详情。 */
export class SqliteWebDiagnosticsRepository implements WebDiagnosticsRepository {
  readonly #client: Database.Database;

  public constructor(client: Database.Database) {
    this.#client = client;
  }

  /** 从当前页邮箱任务中批量提取关联键，缺失关联的历史记录仍保留在原页。 */
  public taskMailboxKeys(ids: readonly string[]): ReadonlyMap<string, string> {
    const rows = this.#client
      .prepare(
        `SELECT id, json_extract(private_state, '$.mailboxKey') AS mailboxKey
         FROM tasks
         WHERE task_type = 'mailbox.sync@v1' AND id IN (SELECT value FROM json_each(?))
           AND json_type(private_state, '$.mailboxKey') = 'text'`,
      )
      .all(JSON.stringify(ids)) as { id: string; mailboxKey: string }[];
    return new Map(rows.map(({ id, mailboxKey }) => [id, mailboxKey]));
  }

  /** 当前页普通任务一次关联来源和同步运行，仅投影 WebTask 所需安全字段。 */
  public getTaskDetails(
    ids: readonly string[],
    view: 'list' | 'detail' = 'detail',
  ): readonly WebTask[] {
    // 1、空页无需访问数据库；ID 通过 JSON 参数绑定，避免动态拼接用户输入。
    if (ids.length === 0) return [];
    // 只读取批量进度、平台错误和多来源关联需要的输入，避免将整份同步检查点反复送入 JS。
    const rows = this.#client
      .prepare(
        `
      SELECT CASE task.task_type
          WHEN 'source.sync' THEN json_object('sourceIds', json_extract(task.private_state,'$.sourceIds'))
          WHEN 'source.job-detail' THEN json_object('total',json_array_length(task.private_state,'$.items'))
          WHEN 'match.score-batch' THEN task.private_state
          ELSE '{}' END AS private_state,
        CASE WHEN task.task_type IN ('match.score-batch','source.job-detail') AND task.status<>'pending'
          OR (task.task_type GLOB 'platform.*' AND task.status='failed')
          THEN task.public_state END AS public_state,
        json_object(
        'kind', 'task', 'id', task.id, 'taskType', task.task_type, 'status', task.status,
        'attemptCount', task.attempt_count,
        'jobDetailBatch', CASE WHEN task.task_type='source.job-detail' AND source.id IS NOT NULL AND json_array_length(task.private_state,'$.items')>0 THEN json_object(
          'runId',coalesce(task.source_run_id,json_extract(task.private_state,'$.runId')),'companyName',company.name,'channel',channel.channel,'sourceSlug',source.slug
        ) END,
        'errorSummary', CASE WHEN task.status NOT IN ('pending', 'running') THEN task.error_summary END,
        'cancelRequested', json(CASE WHEN task.cancel_requested_at IS NULL THEN 'false' ELSE 'true' END),
        'createdAt', strftime('%Y-%m-%dT%H:%M:%fZ', task.created_at / 1000.0, 'unixepoch'),
        'startedAt', CASE WHEN task.status <> 'pending' THEN
          strftime('%Y-%m-%dT%H:%M:%fZ', task.started_at / 1000.0, 'unixepoch') END,
        'finishedAt', CASE WHEN task.status NOT IN ('pending', 'running') THEN
          strftime('%Y-%m-%dT%H:%M:%fZ', task.finished_at / 1000.0, 'unixepoch') END,
        'errorCategory',CASE WHEN task.status NOT IN ('pending','running') THEN task.error_category END,
        'syncScoring', CASE WHEN @includeScoring AND task.task_type = 'source.sync' AND task.status <> 'pending' AND
            json_type(task.public_state, '$.scoring') = 'object' THEN
          json_extract(task.public_state, '$.scoring') ELSE NULL END,
        'sourceSync', CASE WHEN source.id IS NULL OR task.task_type<>'source.sync' THEN NULL ELSE json_object(
          'companyName', company.name, 'channel', channel.channel,
          'sourceSlug', source.slug, 'adapterKey', source.adapter_key,
          'trigger', json_extract(task.private_state, '$.trigger'),
          'run', CASE WHEN run.id IS NULL THEN NULL ELSE json_object(
            'id', run.id, 'status', run.status, 'coverage', run.coverage,
            'stats', json(run.stats_json), 'errorCategory', run.error_category,
            'errorSummary', run.error_summary
          ) END
        ) END
      ) AS detail_json
      FROM tasks task
      LEFT JOIN job_sources source ON task.task_type IN ('source.sync','source.job-detail')
        AND source.id = COALESCE(task.source_id, json_extract(task.private_state, '$.sourceIds[0]'), json_extract(task.private_state, '$.sourceId'))
        AND (task.task_type='source.job-detail' OR json_extract(task.private_state, '$.trigger') IN ('manual', 'schedule', 'retry'))
      LEFT JOIN companies company ON company.id = source.company_id
      LEFT JOIN source_channels channel ON channel.id = source.channel_id
      LEFT JOIN ${scanTaskProjection} run ON run.id=task.id AND run.source_id=source.id
      WHERE task.id IN (SELECT value FROM json_each(@ids))
    `,
      )
      .all({ ids: JSON.stringify(ids), includeScoring: view === 'detail' ? 1 : 0 }) as {
      readonly detail_json: string;
      readonly private_state: string;
      readonly public_state: string | null;
    }[];
    // 2、与单任务详情共用运行时校验，阻止原始执行数据进入页面。
    return rows.map((row) => {
      const payload = JSON.parse(row.private_state) as { readonly sourceIds?: unknown };
      const detail = JSON.parse(row.detail_json) as Record<string, unknown>;
      const result =
        detail.status !== 'pending' && row.public_state
          ? (JSON.parse(row.public_state) as { progress?: { failure?: unknown } } | null)
          : null;
      // 只投影已失败的平台任务中经过校验的诊断，不暴露检查点原文。
      const failure =
        detail.status === 'failed' && String(detail.taskType).startsWith('platform.')
          ? platformProgressSchema.shape.failure.safeParse(result?.progress?.failure)
          : null;
      // 详情按冻结位置汇总，禁止把列表原文送到客户端。
      if (detail.jobDetailBatch) {
        const total = (payload as { total: number }).total;
        const progress = result as { completed?: number[]; failures?: unknown[] } | null;
        const succeeded = progress?.completed?.length ?? 0;
        const failures = progress?.failures ?? [];
        const left = total - succeeded - failures.length;
        const running = detail.status === 'running' && left > 0 ? 1 : 0;
        const cancelled = detail.status === 'cancelled' ? left : 0;
        Object.assign(detail.jobDetailBatch, {
          ...(view === 'detail' ? { failures } : {}),
          counts: {
            total,
            succeeded,
            failed: failures.length,
            running,
            cancelled,
            pending: left - running - cancelled,
          },
        });
      }
      const navigation =
        view === 'detail'
          ? this.#navigation(String(detail.id), String(detail.taskType))
          : undefined;
      const task = webTaskSchema.parse({
        ...detail,
        batchProgress: presentBatchProgress(String(detail.taskType), payload, result),
        ...(failure?.success && failure.data
          ? { diagnostic: describePlatformFailure(failure.data) }
          : {}),
        ...(navigation ? { navigation } : {}),
      });
      if (!task.sourceSync || !Array.isArray(payload.sourceIds)) return task;
      const sourceIds = payload.sourceIds.filter((id): id is string => typeof id === 'string');
      if (sourceIds.length < 2) return task;
      const trigger = task.sourceSync.trigger;
      const sources = sourceIds.flatMap((sourceId) => {
        const detail = this.#getSourceSyncTaskDetail({
          taskId: task.id,
          sourceId,
          trigger,
        });
        return detail ? [detail] : [];
      });
      return webTaskSchema.parse({ ...task, sourceSync: { ...task.sourceSync, sources } });
    });
  }

  /** 明细按需查出可导航的真实职位范围及业务身份；无关联时仍返回合法空结果。 */
  #navigation(id: string, type: string): WebTask['navigation'] {
    if (
      !type.startsWith('platform.') &&
      !type.startsWith('match.') &&
      !type.startsWith('interview.experience-research') &&
      type !== 'source.job-detail' &&
      type !== 'resume.profile.extract'
    )
      return undefined;
    const row = this.#client
      .prepare(
        `SELECT
      CASE WHEN task_type='resume.profile.extract' THEN json_extract(private_state,'$.profileId') END AS profileId,
      CASE WHEN task_type IN ('match.score-job','match.score-batch','match.compute-revision') THEN json_extract(private_state,'$.profileVersionId') END AS profileVersionId,
      CASE WHEN task_type='interview.experience-research' THEN id WHEN task_type='interview.experience-research.execute' THEN json_extract(private_state,'$.requestId') END AS researchId
      FROM tasks WHERE id=?`,
      )
      .get(id) as { profileId: unknown; profileVersionId: unknown; researchId: unknown };
    const identity = (value: unknown): string | null => z.uuid().safeParse(value).data ?? null;
    const jobScopes =
      type.startsWith('platform.') || type.startsWith('match.') || type === 'source.job-detail'
        ? (this.#client
            .prepare(
              `SELECT s.source_kind AS sourceKind,s.provider_key AS provider,min(j.id) AS jobId,count(*) AS count
        FROM jobs j JOIN job_sources s ON s.id=j.source_id WHERE j.id IN (${taskJobIdsSql})
        GROUP BY s.source_kind,s.provider_key`,
            )
            .all(id) as NonNullable<WebTask['navigation']>['jobScopes'])
        : [];
    const navigation = {
      profileId: identity(row.profileId),
      profileVersionId: identity(row.profileVersionId),
      researchId: identity(row.researchId),
      jobScopes,
    };
    return navigation.profileId || navigation.researchId || jobScopes.length
      ? navigation
      : undefined;
  }

  /** 在同一个读快照内计算筛选总数和当前页，空页也保留总数供应用层回落。 */
  public listTaskEntries(input: TaskListQuery): {
    readonly items: readonly WebTaskListEntry[];
    readonly total: number;
  } {
    const conditions: string[] = [];
    const parameters: Record<string, string | number> = {};
    if (input.since !== undefined) {
      conditions.push('created_at >= @since');
      parameters.since = input.since;
    }
    if (input.before !== undefined) {
      conditions.push('created_at < @before');
      parameters.before = input.before;
    }
    const statuses = input.statuses ?? (input.status ? [input.status] : []);
    if (statuses.length > 0) conditions.push(taskStatusPredicate(statuses));
    if (input.taskType) {
      parameters.taskType = input.taskType;
      conditions.push('task_type=@taskType');
    }
    if (input.taskGroup) {
      parameters.groupMembers = JSON.stringify(taskGroupMembers(input.taskGroup));
      conditions.push(
        `task_type ${input.taskGroup === 'other' ? 'NOT IN' : 'IN'} (SELECT value FROM json_each(@groupMembers))`,
      );
    }
    const query = input.taskQuery?.trim().slice(0, taskSearchMaxLength);
    if (query) {
      parameters.taskTerms = taskSearchTerms(this.#client, query);
      parameters.taskNames = boundTaskSearchNames;
      conditions.push(taskSearchCondition);
    }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    // 排序值与页面显示口径一致，缺失耗时置后，同值按创建时间和 ID 稳定分页。
    const order = input.taskOrder;
    const sortKey =
      order?.field === 'duration'
        ? "CASE WHEN status NOT IN ('pending', 'running') AND finished_at >= started_at THEN finished_at - started_at END"
        : order?.field === 'attempts'
          ? 'attempt_count'
          : null;
    const direction = order?.direction === 'asc' ? 'ASC' : 'DESC';
    const orderBy = sortKey
      ? `sort_key ${direction} NULLS LAST, created_at DESC, id`
      : 'created_at DESC, id';
    const rows = this.#client
      .prepare(
        `
      WITH task_entries AS (
        SELECT id,task_type,created_at,status,attempt_count,started_at,finished_at,
         error_category,error_summary${query ? ',source_id,private_state' : ''}
        FROM tasks
      )${query ? ', task_search_names AS MATERIALIZED (SELECT key AS type, value AS name FROM json_each(@taskNames))' : ''}, filtered AS MATERIALIZED (
        SELECT id,created_at${sortKey ? `, ${sortKey} AS sort_key` : ''} FROM task_entries
        ${query ? 'LEFT JOIN task_search_names search_labels ON search_labels.type = task_entries.task_type' : ''}
        ${where}
      )
      SELECT page.id,counts.total FROM (SELECT count(*) total FROM filtered) counts
      LEFT JOIN (SELECT * FROM filtered ORDER BY ${orderBy} LIMIT @limit OFFSET @offset) page ON TRUE
      ORDER BY ${orderBy}`,
      )
      .all({ ...parameters, limit: input.limit, offset: input.offset }) as {
      id: string | null;
      total: number;
    }[];
    return {
      total: rows[0]?.total ?? 0,
      items: rows.flatMap((row) => (row.id ? [{ kind: 'task' as const, taskId: row.id }] : [])),
    };
  }

  /** 执行数据库组件对外暴露的操作。 */
  public listAgentRuns(input: {
    readonly limit: number;
    readonly offset: number;
    readonly since?: number;
    readonly before?: number;
  }): {
    readonly items: readonly WebAgentRunSummary[];
    readonly total: number;
  } {
    const conditions: string[] = [];
    const parameters: number[] = [];
    if (input.since !== undefined) {
      conditions.push('started_at >= ?');
      parameters.push(input.since);
    }
    if (input.before !== undefined) {
      conditions.push('started_at < ?');
      parameters.push(input.before);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const count = this.#client
      .prepare(`SELECT COUNT(*) AS total FROM agent_runs ${where}`)
      .get(...parameters) as {
      readonly total: number;
    };
    const requestedPage = Math.floor(input.offset / input.limit) + 1;
    const totalPages = Math.max(1, Math.ceil(count.total / input.limit));
    const offset = (Math.min(requestedPage, totalPages) - 1) * input.limit;
    const rows = this.#client
      .prepare(
        `SELECT ${columns} FROM agent_runs ${where} ORDER BY started_at DESC, id ASC LIMIT ? OFFSET ?`,
      )
      .all(...parameters, input.limit, offset) as AgentRunRow[];
    return { items: rows.map((row) => summary(row)), total: count.total };
  }

  /** 执行数据库组件对外暴露的操作。 */
  public getAgentRun(id: string): WebAgentRunDetail | null {
    const row = this.#client.prepare(`SELECT ${columns} FROM agent_runs WHERE id = ?`).get(id) as
      AgentRunRow | undefined;
    if (!row) return null;
    const calls = this.#client
      .prepare(
        `SELECT sequence_no,
                json_extract(payload_json, '$.toolKey') AS tool_key,
                json_extract(payload_json, '$.status') AS status,
                json_extract(payload_json, '$.durationMs') AS duration_ms,
                json_extract(payload_json, '$.errorSummary') AS error_summary
         FROM events
         WHERE stream_type = 'agent_run' AND stream_id = ?
           AND event_type = 'agent.tool.finished'
         ORDER BY sequence_no`,
      )
      .all(id) as ToolCallRow[];
    return webAgentRunDetailSchema.parse({
      ...summary(row, new SqliteModelRequestRepository(this.#client).listForRun(id)),
      toolCalls: calls.map((call) => ({
        sequenceNumber: call.sequence_no,
        toolKey: call.tool_key,
        status: call.status,
        durationMs: call.duration_ms,
        errorSummary: call.error_summary,
      })),
    });
  }

  /** 读取聚合任务的单个来源，沿用列表与单来源详情的扫描资格。 */
  #getSourceSyncTaskDetail(input: {
    readonly taskId: string;
    readonly sourceId: string;
    readonly trigger: 'manual' | 'schedule' | 'retry';
  }): WebSourceSyncTaskDetail | null {
    const row = this.#client
      .prepare(
        `SELECT company.name AS company_name, channel.channel, source.slug AS source_slug,
                source.adapter_key, run.id AS run_id, run.status AS run_status,
                run.coverage, run.stats_json, run.error_category, run.error_summary
         FROM tasks task
         JOIN job_sources source ON source.id = ?
         JOIN companies company ON company.id = source.company_id
         JOIN source_channels channel ON channel.id = source.channel_id
         LEFT JOIN ${scanTaskProjection} run ON run.id=task.id AND run.source_id=source.id
         WHERE task.id = ?`,
      )
      .get(input.sourceId, input.taskId) as
      | {
          readonly company_name: string;
          readonly channel: WebSourceSyncTaskDetail['channel'];
          readonly source_slug: string;
          readonly adapter_key: string;
          readonly run_id: string | null;
          readonly run_status: NonNullable<WebSourceSyncTaskDetail['run']>['status'] | null;
          readonly coverage: NonNullable<WebSourceSyncTaskDetail['run']>['coverage'] | null;
          readonly stats_json: string | null;
          readonly error_category: string | null;
          readonly error_summary: string | null;
        }
      | undefined;
    if (!row) return null;
    return webSourceSyncTaskDetailSchema.parse({
      companyName: row.company_name,
      channel: row.channel,
      sourceSlug: row.source_slug,
      adapterKey: row.adapter_key,
      trigger: input.trigger,
      run:
        row.run_id && row.run_status && row.coverage
          ? {
              id: row.run_id,
              status: row.run_status,
              coverage: row.coverage,
              stats: JSON.parse(row.stats_json ?? '{}') as unknown,
              errorCategory: row.error_category,
              errorSummary: row.error_summary,
            }
          : null,
    });
  }
}
