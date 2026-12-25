import { logDiagnostic } from '@jobhunter/common/logging';
import { currentTaskExecution } from '@jobhunter/common/tasks';
import { currentJobContentSql } from './current-job-sql.js';
import { withOfficialSyncPageSize } from '../sources/catalog/official-page-size.js';
import { SOURCE_COLLECTION_OVERRIDES_KEY, sourceCollectionSchema } from '../ports/settings.js';
import type {
  CachedSourceJobDetail,
  FinishSyncRunInput,
  SourceSyncPolicy,
  StartSyncRunInput,
  StartSyncRunResult,
  SyncRepository,
  SyncRunStats,
  SyncSourceRecord,
} from '../sync/model.js';
import type { CurrentJobRecord } from '../ports/jobs.js';
import {
  canonicalJson,
  parseContentHash,
  parseId,
  utcInstant,
  type ContentHash,
  type JobSourceId,
  type SyncRunId,
  type UtcInstant,
} from '@jobhunter/common/domain';
import { parseNormalizedJob, revisionNumber } from '@jobhunter/recruitment/domain';
import type Database from 'better-sqlite3';
import { z } from 'zod';

const ORPHANED_RUN_RECOVERY_MS = 15 * 60_000;
/** 只把页面使用的汇总值写入任务，过滤原因保留在日志。 */
function summaryStats(stats: SyncRunStats): typeof initialStats {
  const {
    skippedNonDomestic,
    skippedUnknownRegion,
    skippedOutOfScope,
    followupEnqueued,
    ...counts
  } = stats;
  void followupEnqueued;
  return { ...counts, filtered: skippedNonDomestic + skippedUnknownRegion + skippedOutOfScope };
}
const initialStats = {
  discovered: 0,
  created: 0,
  unchanged: 0,
  revised: 0,
  restored: 0,
  staled: 0,
  closed: 0,
  isolated: 0,
  filtered: 0,
  skippedMissingOfficialBody: 0,
};

const syncPolicySchema: z.ZodType<SourceSyncPolicy> = z
  .object({
    staleAfterMisses: z.number().int().min(1),
    closeAfterMisses: z.number().int().min(1),
    degradedAfterFailures: z.number().int().min(1),
    unhealthyAfterFailures: z.number().int().min(1),
    enrichNewRevisions: z.boolean(),
    requestTimeoutMs: z.number().int().min(100).max(120_000),
  })
  .refine((policy) => policy.closeAfterMisses >= policy.staleAfterMisses)
  .refine((policy) => policy.unhealthyAfterFailures >= policy.degradedAfterFailures);

/** 数据库查询结果对应的行结构。 */
interface SourceRow {
  readonly id: string;
  readonly company_id: string;
  readonly adapter_key: string;
  readonly config_json: string;
  readonly collection_json: string | null;
  readonly sync_policy_version: string;
  readonly sync_policy_json: string;
  readonly enabled: number;
  readonly consecutive_failures: number;
  readonly health_status: SyncSourceRecord['healthStatus'];
  readonly last_success_at: number | null;
  readonly cursor_out_json: string | null;
}

/** 数据库查询结果对应的行结构。 */
interface CurrentJobRow {
  readonly id: string;
  readonly revision_id: string;
  readonly source_id: string;
  readonly external_job_id: string;
  readonly revision_no: number;
  readonly content_hash: string;
  readonly snapshot_json: string;
  readonly status: 'active' | 'stale' | 'closed';
  readonly missing_count: number;
  readonly last_seen_at: number;
  readonly closed_at: number | null;
}

/** 执行数据库结果的解析、转换或持久化辅助逻辑。 */
function currentJob(row: CurrentJobRow): CurrentJobRecord {
  return {
    jobId: parseId(row.id, 'Job'),
    revisionId: parseId(row.revision_id, 'JobRevision'),
    identity: {
      sourceId: parseId(row.source_id, 'JobSource'),
      externalJobId: row.external_job_id,
    },
    revisionNumber: revisionNumber(row.revision_no),
    contentHash: parseContentHash(row.content_hash),
    normalized: parseNormalizedJob(JSON.parse(row.snapshot_json) as unknown),
    lifecycle: {
      status: row.status,
      missingCount: row.missing_count,
      lastSeenAt: utcInstant(row.last_seen_at),
      closedAt: row.closed_at === null ? null : utcInstant(row.closed_at),
    },
  };
}

/** 管理同步运行、已见职位和来源同步游标。 */
export class SqliteSyncRepository implements SyncRepository {
  readonly #client: Database.Database;

  public constructor(
    client: Database.Database,
    private readonly blockedSources?: () => ReadonlySet<string>,
  ) {
    this.#client = client;
  }

  /** 执行数据库组件对外暴露的操作。 */
  public getSource(sourceId: JobSourceId): SyncSourceRecord | null {
    const row = this.#client
      .prepare(
        `SELECT s.id, s.company_id, s.adapter_key, s.config_json, s.sync_policy_version,
                (SELECT json_extract(value_json, '$."' || s.id || '"')
                 FROM application_settings WHERE key = ?) AS collection_json,
                s.sync_policy_json,
                CASE WHEN s.enabled = 1 AND company.enabled = 1 AND channel.enabled = 1
                          AND s.support_status <> 'blocked'
                     THEN 1 ELSE 0 END AS enabled,
                s.consecutive_failures, s.health_status, s.last_success_at,
                s.cursor_json AS cursor_out_json
         FROM job_sources s
         JOIN companies company ON company.id = s.company_id
         JOIN source_channels channel ON channel.id = s.channel_id
         WHERE s.id = ?`,
      )
      .get(SOURCE_COLLECTION_OVERRIDES_KEY, sourceId) as SourceRow | undefined;
    if (!row) return null;
    // 与来源同一读快照取得参数，分页和必要详情不再重新读取设置。
    const collection = sourceCollectionSchema.parse(
      JSON.parse(row.collection_json ?? '{}') as unknown,
    );
    const extensionDisabled = this.blockedSources?.().has(row.id) ?? false;
    return {
      id: parseId(row.id, 'JobSource'),
      companyId: parseId(row.company_id, 'Company'),
      adapterKey: row.adapter_key,
      config: withOfficialSyncPageSize(
        row.adapter_key,
        JSON.parse(row.config_json) as unknown,
        collection.pageSize,
      ),
      ...(collection.requestIntervalMs !== undefined
        ? { requestIntervalMs: collection.requestIntervalMs }
        : {}),
      syncPolicyVersion: row.sync_policy_version,
      syncPolicy: syncPolicySchema.parse(JSON.parse(row.sync_policy_json) as unknown),
      enabled: row.enabled === 1 && !extensionDisabled,
      ...(extensionDisabled ? { extensionDisabled: true } : {}),
      cursor: row.cursor_out_json === null ? null : (JSON.parse(row.cursor_out_json) as unknown),
      consecutiveFailures: row.consecutive_failures,
      healthStatus: row.health_status,
      lastSuccessAt: row.last_success_at === null ? null : utcInstant(row.last_success_at),
    };
  }

  /** 执行数据库组件对外暴露的操作。 */
  public startRun(input: StartSyncRunInput): StartSyncRunResult {
    // 1、直接导入创建自身的同步记录，Worker 始终复用当次任务。
    const execution = currentTaskExecution();
    const runId = execution ? parseId(execution.taskId, 'SyncRun') : input.id;
    const active = this.#client
      .prepare(
        `SELECT t.id,t.started_at,t.lease_owner FROM job_sources s JOIN tasks t ON t.id=s.active_sync_task_id WHERE s.id=?`,
      )
      .get(input.sourceId) as
      { id: string; started_at: number; lease_owner: string | null } | undefined;
    if (active) {
      if (
        active.lease_owner !== null ||
        active.started_at > input.startedAt - ORPHANED_RUN_RECOVERY_MS
      )
        return { kind: 'conflict', runId: parseId(active.id, 'SyncRun') };
      this.#client
        .prepare(
          "UPDATE tasks SET status='cancelled',error_category='cancelled',finished_at=? WHERE id=?",
        )
        .run(input.startedAt, active.id);
    }
    if (!execution)
      this.#client
        .prepare(
          `INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,attempt_count,available_at,created_at,started_at)
    VALUES(?,'source.sync',?,'running',?,1,?,?,?)`,
        )
        .run(
          runId,
          canonicalJson({ sourceId: input.sourceId, trigger: input.trigger }),
          'source.sync:' + runId,
          input.startedAt,
          input.startedAt,
          input.startedAt,
        );
    // 2、物理来源互斥独立于渠道分组，防止手动同步与不同周期的计划重叠。
    if (
      !this.#client
        .prepare(
          "UPDATE job_sources SET active_sync_task_id=? WHERE id=? AND source_kind='official' AND active_sync_task_id IS NULL",
        )
        .run(runId, input.sourceId).changes
    )
      throw new Error('Unavailable official source.');
    this.#client
      .prepare(
        'DELETE FROM sync_seen_jobs WHERE task_id=? AND job_id IN (SELECT id FROM jobs WHERE source_id=?)',
      )
      .run(runId, input.sourceId);
    const summary = {
      status: 'running',
      coverage: 'unknown',
      stats: initialStats,
      startedAt: input.startedAt,
    };
    if (
      !this.#client
        .prepare(
          `UPDATE tasks SET public_state=json_set(coalesce(public_state,'{}'),?,json(?))
      WHERE id=? AND task_type='source.sync' AND status='running'`,
        )
        .run('$.scans.' + input.sourceId, canonicalJson(summary), runId).changes
    )
      throw new Error('Synchronization is not running.');
    return { kind: 'started', runId };
  }

  /** 写回之前在相同事务内确认仍是当前列表内容。 */
  public isCurrentDetailInput(
    sourceId: JobSourceId,
    externalJobId: string,
    hash: ContentHash,
  ): boolean {
    return !!this.#client
      .prepare(
        `SELECT 1 FROM jobs WHERE source_id = ? AND external_job_id = ?
           AND source_payload_hash = ? AND missing_count = 0 AND status = 'active'`,
      )
      .get(sourceId, externalJobId, hash);
  }

  /** 下架已得到确认，旧的临时错误不再适用于当前职位。 */
  public clearJobDetailFailure(
    sourceId: JobSourceId,
    externalJobId: string,
    hash: ContentHash,
  ): void {
    this.#client
      .prepare(
        `DELETE FROM source_job_details WHERE source_id=? AND external_job_id=?
         AND list_content_hash=? AND status='failed'`,
      )
      .run(sourceId, externalJobId, hash);
  }

  /** 缓存必须同时命中职位、列表输入和适配器版本。 */
  public getCachedJobDetail(
    sourceId: JobSourceId,
    externalJobId: string,
    listContentHash: ContentHash,
    adapterVersion: string,
  ): CachedSourceJobDetail | null {
    const row = this.#client
      .prepare(
        `SELECT detail_json, list_content_hash, adapter_version, fetched_at
         FROM source_job_details
         WHERE source_id = ? AND external_job_id = ? AND status = 'succeeded'
           AND adapter_version = ? AND list_content_hash = ?`,
      )
      .get(sourceId, externalJobId, adapterVersion, listContentHash) as
      | {
          readonly detail_json: string;
          readonly list_content_hash: string;
          readonly adapter_version: string;
          readonly fetched_at: number;
        }
      | undefined;
    if (!row) return null;
    return {
      detail: JSON.parse(row.detail_json) as unknown,
      fetchedAt: utcInstant(row.fetched_at),
      listContentHash: parseContentHash(row.list_content_hash),
      adapterVersion: row.adapter_version,
    };
  }

  /** 执行数据库组件对外暴露的操作。 */
  public recordJobDetailSuccess(input: {
    readonly sourceId: JobSourceId;
    readonly externalJobId: string;
    readonly listContentHash: ContentHash;
    readonly adapterVersion: string;
    readonly detail: unknown;
    readonly fetchedAt: UtcInstant;
  }): void {
    this.#client
      .prepare(
        `INSERT INTO source_job_details
         (source_id, external_job_id, list_content_hash, adapter_version, status, detail_json,
          error_category, error_summary, fetched_at, updated_at)
         VALUES (?, ?, ?, ?, 'succeeded', ?, NULL, NULL, ?, ?)
         ON CONFLICT(source_id, external_job_id) DO UPDATE SET
           list_content_hash = excluded.list_content_hash,
           adapter_version = excluded.adapter_version,
           status = 'succeeded', detail_json = excluded.detail_json,
           error_category = NULL, error_summary = NULL,
           fetched_at = excluded.fetched_at, updated_at = excluded.updated_at`,
      )
      .run(
        input.sourceId,
        input.externalJobId,
        input.listContentHash,
        input.adapterVersion,
        canonicalJson(input.detail),
        input.fetchedAt,
        input.fetchedAt,
      );
  }

  /** 执行数据库组件对外暴露的操作。 */
  public recordJobDetailFailure(input: {
    readonly sourceId: JobSourceId;
    readonly externalJobId: string;
    readonly listContentHash: ContentHash;
    readonly adapterVersion: string;
    readonly errorCategory: string;
    readonly errorSummary: string;
    readonly occurredAt: UtcInstant;
  }): void {
    this.#client
      .prepare(
        `INSERT INTO source_job_details
         (source_id, external_job_id, list_content_hash, adapter_version, status, detail_json,
          error_category, error_summary, fetched_at, updated_at)
         VALUES (?, ?, ?, ?, 'failed', NULL, ?, ?, NULL, ?)
         ON CONFLICT(source_id, external_job_id) DO UPDATE SET
           list_content_hash = excluded.list_content_hash,
           adapter_version = excluded.adapter_version,
           status = 'failed', detail_json = NULL,
           error_category = excluded.error_category, error_summary = excluded.error_summary,
           fetched_at = NULL, updated_at = excluded.updated_at
         WHERE source_job_details.status != 'succeeded'`,
      )
      .run(
        input.sourceId,
        input.externalJobId,
        input.listContentHash,
        input.adapterVersion,
        input.errorCategory,
        input.errorSummary,
        input.occurredAt,
      );
  }

  /** 执行数据库组件对外暴露的操作。 */
  public recordItemFailure(input: {
    readonly id: string;
    readonly runId: SyncRunId;
    readonly sourceId: JobSourceId;
    readonly externalJobId: string;
    readonly stage: 'normalize' | 'identity' | 'detail';
    readonly errorCategory: string;
    readonly errorSummary: string;
    readonly sourceUrl: string;
    readonly occurredAt: UtcInstant;
  }): void {
    this.#client
      .prepare(
        `INSERT INTO events
         (id, stream_type, stream_id, sequence_no, event_type, payload_json, occurred_at)
         SELECT ?, 'sync_run', ?, COALESCE(MAX(sequence_no), 0) + 1,
                'sync.item.failed', ?, ?
         FROM events WHERE stream_type = 'sync_run' AND stream_id = ?`,
      )
      .run(
        input.id,
        input.runId,
        JSON.stringify({
          sourceId: input.sourceId,
          externalJobId: input.externalJobId,
          stage: input.stage,
          errorCategory: input.errorCategory,
          errorSummary: input.errorSummary,
          sourceUrl: input.sourceUrl,
        }),
        input.occurredAt,
        input.runId,
      );
  }

  /** 执行数据库组件对外暴露的操作。 */
  public findUnseenJobs(
    sourceId: JobSourceId,
    runId: SyncRunId,
    limit: number,
  ): readonly CurrentJobRecord[] {
    const rows = this.#client
      .prepare(
        `SELECT j.id, r.id AS revision_id, j.source_id, j.external_job_id, j.status, j.missing_count,
                j.last_seen_at, j.closed_at, r.revision_no, r.content_hash, r.snapshot_json
         FROM jobs j
         JOIN ${currentJobContentSql} r ON r.job_id = j.id
          AND r.revision_no = (SELECT MAX(r2.revision_no) FROM ${currentJobContentSql} r2 WHERE r2.job_id = j.id)
         WHERE j.source_id = ?
           AND NOT EXISTS (SELECT 1 FROM sync_seen_jobs seen
                           WHERE seen.task_id = ? AND seen.job_id = j.id)
         ORDER BY j.id LIMIT ?`,
      )
      .all(sourceId, runId, limit) as CurrentJobRow[];
    return rows.map(currentJob);
  }

  /** 执行数据库组件对外暴露的操作。 */
  public markMissingProcessed(runId: SyncRunId, jobId: CurrentJobRecord['jobId']): void {
    this.#client
      .prepare('INSERT INTO sync_seen_jobs (task_id, job_id) VALUES (?, ?) ON CONFLICT DO NOTHING')
      .run(runId, jobId);
  }

  /** 执行数据库组件对外暴露的操作。 */
  public finishRun(input: FinishSyncRunInput): boolean {
    const evidence = input.coverageEvidence as {
      absenceReliable?: boolean;
      reason?: string | null;
    } | null;
    const summary = {
      status: input.status,
      coverage: input.coverage,
      stats: summaryStats(input.stats),
      absenceReliable: evidence?.absenceReliable === true,
      reason: evidence?.reason ?? null,
      errorCategory: input.errorCategory,
      errorSummary: input.errorSummary,
      finishedAt: input.finishedAt,
    };
    const path = '$.scans.' + input.sourceId;
    const execution = currentTaskExecution();
    // 3、先校验执行权，再提交缺失判断、健康状态和游标。Worker 还要继续其他来源与评分。
    const updated = this.#client
      .prepare(
        `UPDATE tasks SET public_state=json_set(public_state,@path,json_set(json(@summary),'$.startedAt',json_extract(public_state,@path||'.startedAt'))),
      status=CASE WHEN @direct THEN @status ELSE status END,finished_at=CASE WHEN @direct THEN @finished END,
      error_category=CASE WHEN @direct THEN @category END,error_summary=CASE WHEN @direct THEN @error END
      WHERE id=@task AND task_type='source.sync' AND status='running' AND EXISTS(SELECT 1 FROM job_sources WHERE id=@source AND active_sync_task_id=@task)`,
      )
      .run({
        path,
        summary: canonicalJson(summary),
        direct: execution ? 0 : 1,
        status: input.status === 'partial' ? 'succeeded' : input.status,
        finished: input.finishedAt,
        category: input.errorCategory,
        error: input.errorSummary,
        task: input.runId,
        source: input.sourceId,
      });
    if (!updated.changes) return false;
    logDiagnostic('info', 'source.discovery', {
      sourceId: input.sourceId,
      stats: input.stats,
      coverage: input.coverage,
      evidence: input.coverageEvidence,
      error: input.errorSummary,
    });
    this.#client
      .prepare(
        `UPDATE job_sources SET active_sync_task_id=NULL,cursor_json=COALESCE(?,cursor_json),health_status = ?, consecutive_failures = ?,
           last_success_at = CASE WHEN ? = 'succeeded' THEN ? ELSE last_success_at END,
           last_failure_at = CASE WHEN ? IN ('failed', 'partial') THEN ? ELSE last_failure_at END,
           updated_at = ? WHERE id = ?`,
      )
      .run(
        input.status === 'succeeded' && input.cursorOut !== null
          ? canonicalJson(input.cursorOut)
          : null,
        input.sourceHealth,
        input.consecutiveFailures,
        input.status,
        input.finishedAt,
        input.status,
        input.finishedAt,
        input.finishedAt,
        input.sourceId,
      );
    return true;
  }

  /** 执行数据库组件对外暴露的操作。 */
  public cleanupSeen(runId: SyncRunId): void {
    this.#client.prepare('DELETE FROM sync_seen_jobs WHERE task_id=?').run(runId);
  }

  /** 进度快照只更新活跃运行，避免迟到写入覆盖最终统计。 */
  public recordProgress(runId: SyncRunId, stats: SyncRunStats): void {
    this.#client
      .prepare(
        `UPDATE tasks SET public_state=json_set(public_state,'$.scans.'||s.id||'.stats',json(?))
      FROM job_sources s WHERE tasks.id=? AND s.active_sync_task_id=tasks.id AND tasks.status='running'`,
      )
      .run(canonicalJson(summaryStats(stats)), runId);
  }
}
