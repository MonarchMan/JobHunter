import { scanTaskProjection } from './scan-task-sql.js';
import { currentTaskExecution } from '@jobhunter/common/tasks';
import { currentJobContentSql } from './current-job-sql.js';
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
const INITIAL_SYNC_RUN_STATS_JSON = canonicalJson({
  discovered: 0,
  created: 0,
  unchanged: 0,
  revised: 0,
  restored: 0,
  staled: 0,
  closed: 0,
  isolated: 0,
  skippedNonDomestic: 0,
  skippedUnknownRegion: 0,
  skippedOutOfScope: 0,
  skippedMissingOfficialBody: 0,
  followupEnqueued: 0,
} satisfies SyncRunStats);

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
                s.sync_policy_json,
                CASE WHEN s.enabled = 1 AND company.enabled = 1 AND channel.enabled = 1
                          AND s.support_status <> 'blocked'
                     THEN 1 ELSE 0 END AS enabled,
                s.consecutive_failures, s.health_status, s.last_success_at,
                (SELECT r.cursor_out_json FROM ${scanTaskProjection} r
                 WHERE r.source_id = s.id AND r.status = 'succeeded'
                   AND r.cursor_out_json IS NOT NULL
                 ORDER BY r.finished_at DESC LIMIT 1) AS cursor_out_json
         FROM job_sources s
         JOIN companies company ON company.id = s.company_id
         JOIN source_channels channel ON channel.id = s.channel_id
         WHERE s.id = ?`,
      )
      .get(sourceId) as SourceRow | undefined;
    if (!row) return null;
    const extensionDisabled = this.blockedSources?.().has(row.id) ?? false;
    return {
      id: parseId(row.id, 'JobSource'),
      companyId: parseId(row.company_id, 'Company'),
      adapterKey: row.adapter_key,
      config: JSON.parse(row.config_json) as unknown,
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
    // 1、扫描绑定当前主任务及领取次数；直接调用用于离线导入与测试。
    const execution = currentTaskExecution();
    this.#client
      .prepare(
        `UPDATE tasks SET status='cancelled',error_category='cancelled',
      error_summary='Previous synchronization was interrupted.',finished_at=?
      WHERE task_type='source.scan' AND source_id=? AND status='running' AND parent_task_id IS NULL AND started_at<=?`,
      )
      .run(input.startedAt, input.sourceId, input.startedAt - ORPHANED_RUN_RECOVERY_MS);
    try {
      this.#client
        .prepare(
          `INSERT INTO tasks
        (id,task_type,private_state,public_state,status,idempotency_key,parent_task_id,
         attempt_count,available_at,created_at,started_at)
        VALUES (?,'source.scan',?,?,'running',?,?,1,?,?,?)`,
        )
        .run(
          input.id,
          canonicalJson({
            sourceId: input.sourceId,
            trigger: input.trigger,
            ...(execution ? { parentAttempt: execution.attempt } : {}),
          }),
          canonicalJson({
            status: 'running',
            coverage: input.coverage,
            stats: JSON.parse(INITIAL_SYNC_RUN_STATS_JSON) as unknown,
            coverageEvidence: {},
          }),
          'source.scan:' + input.id,
          execution?.taskId ?? null,
          input.startedAt,
          input.startedAt,
          input.startedAt,
        );
      return { kind: 'started', runId: input.id };
    } catch (error) {
      const running = this.#client
        .prepare(
          "SELECT id FROM tasks WHERE task_type='source.scan' AND source_id=? AND status='running'",
        )
        .get(input.sourceId) as { id: string } | undefined;
      if (running) return { kind: 'conflict', runId: parseId(running.id, 'SyncRun') };
      throw error;
    }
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
                           WHERE seen.sync_run_id = ? AND seen.job_id = j.id)
         ORDER BY j.id LIMIT ?`,
      )
      .all(sourceId, runId, limit) as CurrentJobRow[];
    return rows.map(currentJob);
  }

  /** 执行数据库组件对外暴露的操作。 */
  public markMissingProcessed(runId: SyncRunId, jobId: CurrentJobRecord['jobId']): void {
    this.#client
      .prepare(
        'INSERT INTO sync_seen_jobs (sync_run_id, job_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
      )
      .run(runId, jobId);
  }

  /** 执行数据库组件对外暴露的操作。 */
  public finishRun(input: FinishSyncRunInput): boolean {
    const updated = this.#client
      .prepare(
        `UPDATE tasks SET status = CASE WHEN ? = 'partial' THEN 'succeeded' ELSE ? END,
           private_state=json_set(private_state,'$.cursorOut',json(?)),
           public_state=?, error_category = ?, error_summary = ?, finished_at = ?
         WHERE id = ? AND source_id = ? AND task_type='source.scan' AND status = 'running'`,
      )
      .run(
        input.status,
        input.status,
        input.status === 'succeeded' && input.cursorOut !== null
          ? canonicalJson(input.cursorOut)
          : null,
        canonicalJson({
          status: input.status,
          coverage: input.coverage,
          stats: input.stats,
          coverageEvidence: input.coverageEvidence,
        }),
        input.errorCategory,
        input.errorSummary,
        input.finishedAt,
        input.runId,
        input.sourceId,
      ).changes;
    if (updated !== 1) return false;
    this.#client
      .prepare(
        `UPDATE job_sources SET health_status = ?, consecutive_failures = ?,
           last_success_at = CASE WHEN ? = 'succeeded' THEN ? ELSE last_success_at END,
           last_failure_at = CASE WHEN ? IN ('failed', 'partial') THEN ? ELSE last_failure_at END,
           updated_at = ? WHERE id = ?`,
      )
      .run(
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
    this.#client.prepare('DELETE FROM sync_seen_jobs WHERE sync_run_id = ?').run(runId);
  }

  /** 进度快照只更新活跃运行，避免迟到写入覆盖最终统计。 */
  public recordProgress(runId: SyncRunId, stats: SyncRunStats): void {
    this.#client
      .prepare(
        "UPDATE tasks SET public_state=json_set(public_state,'$.stats',json(?)) WHERE id = ? AND task_type='source.scan' AND status = 'running'",
      )
      .run(canonicalJson(stats), runId);
  }
}
