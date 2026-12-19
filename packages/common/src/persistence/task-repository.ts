import { randomUUID } from 'node:crypto';
import type {
  CancelTaskResult,
  EnqueueTaskResult,
  HandlerRegistry,
  HeartbeatResult,
  PersistedScheduleInput,
  PersistedTaskInput,
  ScheduleRecord,
  TaskErrorCategory,
  TaskListFilter,
  TaskQueue,
  TaskQueueSummary,
  TaskRecord,
  TaskStatus,
} from '../tasks/index.js';
import {
  canonicalJson,
  parseId,
  utcInstant,
  type TaskId,
  type UtcInstant,
} from '@jobhunter/common/domain';
import type Database from 'better-sqlite3';
import { periodicConfigPrefix, periodicConfigProjection } from './periodic-config.js';
import { isSqliteMaintenanceActive } from './maintenance-gate.js';

/** 数据库查询结果对应的行结构。 */
interface TaskRow {
  readonly parent_task_id: string | null;
  readonly id: string;
  readonly task_type: string;
  readonly private_state: string;
  readonly status: TaskStatus;
  readonly priority: number;
  readonly idempotency_key: string;
  readonly concurrency_key: string | null;
  readonly attempt_count: number;
  readonly available_at: number;
  readonly lease_owner: string | null;
  readonly lease_expires_at: number | null;
  readonly last_heartbeat_at: number | null;
  readonly cancel_requested_at: number | null;
  readonly error_category: TaskErrorCategory | null;
  readonly error_summary: string | null;
  readonly public_state: string | null;
  readonly created_at: number;
  readonly started_at: number | null;
  readonly finished_at: number | null;
}

/** 数据库查询结果对应的行结构。 */
interface ScheduleRow {
  readonly id: string;
  readonly schedule_key: string;
  readonly task_type: string;
  readonly payload_json: string;
  readonly cron_expression: string;
  readonly timezone: string;
  readonly enabled: number;
  readonly next_run_at: number;
  readonly last_enqueued_at: number | null;
  readonly created_at: number;
  readonly updated_at: number;
}

/** 数据库查询结果对应的行结构。 */
interface QueueSummaryRow {
  readonly pending: number;
  readonly running: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly cancelled: number;
  readonly expired_leases: number;
  readonly oldest_pending_at: number | null;
}

/** 数据库查询结果对应的行结构。 */
interface ClaimTaskInput {
  readonly taskType: string;
  readonly workerId: string;
  readonly now: UtcInstant;
  readonly leaseDurationMsFor: (taskType: string) => number;
}

/** 数据库查询结果对应的行结构。 */
interface CommitScheduleInput {
  readonly scheduleId: string;
  readonly expectedNextRunAt: UtcInstant;
  readonly occurrenceAt: UtcInstant;
  readonly nextRunAt: UtcInstant;
  readonly task: PersistedTaskInput;
  readonly now: UtcInstant;
}

/** 执行数据库结果的解析、转换或持久化辅助逻辑。 */
function nullableInstant(value: number | null): UtcInstant | null {
  return value === null ? null : utcInstant(value);
}

/** 执行数据库结果的解析、转换或持久化辅助逻辑。 */
function taskFromRow(row: TaskRow): TaskRecord {
  return {
    parentTaskId: row.parent_task_id === null ? null : parseId(row.parent_task_id, 'Task'),
    id: parseId(row.id, 'Task'),
    taskType: row.task_type,
    payload: JSON.parse(row.private_state) as unknown,
    status: row.status,
    priority: row.priority,
    idempotencyKey: row.idempotency_key,
    concurrencyKey: row.concurrency_key,
    attemptCount: row.attempt_count,
    availableAt: utcInstant(row.available_at),
    leaseOwner: row.lease_owner,
    leaseExpiresAt: nullableInstant(row.lease_expires_at),
    lastHeartbeatAt: nullableInstant(row.last_heartbeat_at),
    cancelRequestedAt: nullableInstant(row.cancel_requested_at),
    errorCategory: row.error_category,
    errorSummary: row.error_summary,
    result: row.public_state === null ? null : (JSON.parse(row.public_state) as unknown),
    createdAt: utcInstant(row.created_at),
    startedAt: nullableInstant(row.started_at),
    finishedAt: nullableInstant(row.finished_at),
  };
}

/** 执行数据库结果的解析、转换或持久化辅助逻辑。 */
function scheduleFromRow(row: ScheduleRow): ScheduleRecord {
  return {
    id: row.id,
    scheduleKey: row.schedule_key,
    taskType: row.task_type,
    payload: JSON.parse(row.payload_json) as unknown,
    cronExpression: row.cron_expression,
    timezone: row.timezone,
    enabled: row.enabled === 1,
    nextRunAt: utcInstant(row.next_run_at),
    lastEnqueuedAt: nullableInstant(row.last_enqueued_at),
    createdAt: utcInstant(row.created_at),
    updatedAt: utcInstant(row.updated_at),
  };
}

const TASK_COLUMNS = `
  id, parent_task_id, task_type, private_state, status, priority, idempotency_key, concurrency_key,
  attempt_count, available_at,
  lease_owner, lease_expires_at, last_heartbeat_at, cancel_requested_at,
  error_category, error_summary, public_state, created_at, started_at, finished_at`;

/** 预检与领取使用相同的根任务及后代范围，空根数组不能扩大为全局。 */
const CLAIM_SCOPE = `(? IS NULL OR id IN (
  WITH RECURSIVE workflow(id) AS (
    SELECT value FROM json_each(?)
    UNION SELECT t.id FROM tasks t JOIN workflow w ON t.parent_task_id = w.id
  )
  SELECT id FROM workflow
))`;

const SCHEDULE_COLUMNS = `
  id, schedule_key, task_type, payload_json, cron_expression, timezone, enabled,
  next_run_at, last_enqueued_at, created_at, updated_at`;

/** 实现通用任务队列的入队、租约、完成和失败重试。 */
export class SqliteTaskRepository implements TaskQueue {
  readonly #client: Database.Database;
  readonly #connectionId = randomUUID();
  readonly #expired: Database.Statement<[number]>;
  readonly #saveProgress: Database.Statement<[string, string, string, number, number]>;
  readonly #readyTypes: Database.Statement<[string, number, string | null, string | null]>;
  readonly #maxAttemptsFor: (taskType: string) => number;
  readonly #claimTransaction: (input: {
    readonly rootTaskIds?: readonly string[];
    readonly taskType: string;
    readonly workerId: string;
    readonly now: UtcInstant;
    readonly leaseDurationMsFor: (taskType: string) => number;
  }) => TaskRecord | null;
  readonly #recoveryTransaction: (now: UtcInstant) => {
    readonly recovered: number;
    readonly exhausted: number;
  };
  readonly #cancelTransaction: (taskId: TaskId, requestedAt: UtcInstant) => CancelTaskResult;
  readonly #scheduleTransaction: (input: {
    readonly scheduleId: string;
    readonly expectedNextRunAt: UtcInstant;
    readonly occurrenceAt: UtcInstant;
    readonly nextRunAt: UtcInstant;
    readonly task: PersistedTaskInput;
    readonly now: UtcInstant;
  }) => EnqueueTaskResult | null;

  /** 宿主共用处理器声明，延迟查找以支持队列构造之后登记业务能力。 */
  public static forRegistry(
    client: Database.Database,
    registry: HandlerRegistry,
  ): SqliteTaskRepository {
    return new SqliteTaskRepository(
      client,
      (taskType) => (registry.has(taskType) ? registry.get(taskType).defaultMaxAttempts : 1),
      (taskType, payload, checkpoint) =>
        registry.has(taskType)
          ? registry.get(taskType).retryPayload?.(payload, checkpoint)
          : payload,
      (taskType, payload) => registry.retryBlockReason(taskType, payload),
    );
  }

  /** 注入重试上限与租约恢复的纯输入转换；独立队列默认最多领取三次。 */
  public constructor(
    client: Database.Database,
    maxAttemptsFor: (taskType: string) => number = () => 3,
    private readonly recoverPayload?: (
      taskType: string,
      payload: unknown,
      checkpoint: unknown,
    ) => unknown,
    private readonly retryBlockReason?: (taskType: string, payload: unknown) => string | null,
  ) {
    this.#client = client;
    this.#maxAttemptsFor = maxAttemptsFor;
    // 大批量同步与评分逐条持久化检查点。复用编译结果，每次写入仍完整核验当前分派。
    this.#saveProgress = client.prepare(
      `UPDATE tasks SET public_state = ? WHERE id = ? AND status = 'running' AND lease_owner = ?
         AND attempt_count = ? AND lease_expires_at > ? AND cancel_requested_at IS NULL`,
    );
    // 只复用语句，不缓存任务状态。按类型走领取索引，找到一条到期记录即停止。
    this.#expired = client.prepare(
      "SELECT 1 FROM tasks WHERE status = 'running' AND lease_expires_at <= ? LIMIT 1",
    );
    this.#readyTypes = client
      .prepare(
        `SELECT kind.value FROM json_each(?) AS kind
       WHERE EXISTS (SELECT 1 FROM tasks
         WHERE task_type = kind.value AND status = 'pending' AND available_at <= ? AND ${CLAIM_SCOPE})`,
      )
      .pluck();
    const claimTransaction = client.transaction((input: ClaimTaskInput) =>
      this.#claimInside(input),
    );
    this.#claimTransaction = (input) => claimTransaction.immediate(input);
    const recoveryTransaction = client.transaction((now: UtcInstant) =>
      this.#recoverExpiredInside(now),
    );
    this.#recoveryTransaction = (now) => recoveryTransaction.immediate(now);
    const cancelTransaction = client.transaction((taskId: TaskId, requestedAt: UtcInstant) =>
      this.#cancelInside(taskId, requestedAt),
    );
    this.#cancelTransaction = (taskId, requestedAt) =>
      cancelTransaction.immediate(taskId, requestedAt);
    const scheduleTransaction = client.transaction((input: CommitScheduleInput) =>
      this.#commitScheduleOccurrenceInside(input),
    );
    this.#scheduleTransaction = (input) => scheduleTransaction.immediate(input);
  }

  /** 查询目标及递归子任务，供短生命周期宿主等待完整工作流。 */
  public workflow(rootIds: readonly string[]): readonly TaskRecord[] {
    return (
      this.#client
        .prepare(
          `WITH RECURSIVE workflow(id) AS (SELECT value FROM json_each(?) UNION SELECT t.id FROM tasks t JOIN workflow w ON t.parent_task_id = w.id) SELECT ${TASK_COLUMNS} FROM tasks WHERE id IN (SELECT id FROM workflow)`,
        )
        .all(JSON.stringify(rootIds)) as TaskRow[]
    ).map(taskFromRow);
  }

  /** 手动重试在同一事务记录终态诊断、校验并发并重置执行状态。 */
  public retry(input: PersistedTaskInput): EnqueueTaskResult {
    return this.#client
      .transaction((): EnqueueTaskResult => {
        // 1、先去重操作令牌，完成后的重复提交也不得再运行。
        const current = this.get(input.id);
        if (!current) throw new TypeError('Task was not found.');
        if (
          this.#client
            .prepare('SELECT 1 FROM task_retry_logs WHERE task_id = ? AND retry_token = ?')
            .get(input.id, input.idempotencyKey)
        )
          return { kind: 'idempotent', task: current };
        if (current.status !== 'failed' && current.status !== 'cancelled')
          throw new TypeError('Only failed or cancelled tasks can be retried.');
        // 1.a、已处理的令牌始终可重放；新的请求先核对准入，拒绝时不消耗令牌。
        const reason = this.retryBlockReason?.(current.taskType, input.payload);
        if (reason) throw new TypeError(reason);
        if (current.concurrencyKey) {
          const active = this.#findActiveByConcurrencyKey(current.concurrencyKey);
          if (active) return { kind: 'concurrency_conflict', task: active };
        }
        // 2、只保存已有脱敏诊断，不复制载荷、原始响应或认证字段。
        this.#client
          .prepare(
            `INSERT INTO task_retry_logs
        (task_id, retry_token, error_category, error_summary, attempt_count, started_at, finished_at, retried_at)
        SELECT id, ?, error_category, error_summary, attempt_count, started_at, finished_at, ? FROM tasks WHERE id = ?`,
          )
          .run(input.idempotencyKey, input.createdAt, input.id);
        // 3、保留业务身份、原始幂等键和累计次数；上方日志的累计次数即新一轮预算起点。
        this.#requeue(input.id, input.availableAt, input.payload);
        const task = this.get(input.id);
        if (!task) throw new TypeError('Retried task was not found.');
        return { kind: 'enqueued', task };
      })
      .immediate();
  }

  /** 处理数据库类内部的辅助逻辑。 */
  #insert(input: PersistedTaskInput): TaskRecord {
    const row = this.#client
      .prepare(
        `INSERT INTO tasks
         (id, parent_task_id, task_type, private_state, status, priority, idempotency_key, concurrency_key,
          attempt_count, available_at,
          lease_owner, lease_expires_at, last_heartbeat_at, cancel_requested_at,
          error_category, error_summary, public_state, created_at, started_at, finished_at)
         VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, 0, ?, NULL, NULL, NULL, NULL,
                 NULL, NULL, NULL, ?, NULL, NULL)
         RETURNING ${TASK_COLUMNS}`,
      )
      .get(
        input.id,
        input.parentTaskId ?? null,
        input.taskType,
        canonicalJson(input.payload),
        input.priority,
        input.idempotencyKey,
        input.concurrencyKey,
        input.availableAt,
        input.createdAt,
      ) as TaskRow;
    return taskFromRow(row);
  }

  /** 处理数据库类内部的辅助逻辑。 */
  #resolveInsertConflict(input: PersistedTaskInput, error: unknown): EnqueueTaskResult {
    const idempotent = this.#findByIdempotencyKey(input.idempotencyKey);
    if (idempotent) return { kind: 'idempotent', task: idempotent };
    if (input.concurrencyKey) {
      const active = this.#findActiveByConcurrencyKey(input.concurrencyKey);
      if (active) return { kind: 'concurrency_conflict', task: active };
    }
    throw error;
  }

  /** 执行数据库组件对外暴露的操作。 */
  public enqueue(input: PersistedTaskInput): EnqueueTaskResult {
    try {
      return { kind: 'enqueued', task: this.#insert(input) };
    } catch (error) {
      return this.#resolveInsertConflict(input, error);
    }
  }

  /** 处理数据库类内部的辅助逻辑。 */
  #findByIdempotencyKey(idempotencyKey: string): TaskRecord | null {
    const row = this.#client
      .prepare(`SELECT ${TASK_COLUMNS} FROM tasks WHERE idempotency_key = ?`)
      .get(idempotencyKey) as TaskRow | undefined;
    return row ? taskFromRow(row) : null;
  }

  /** 处理数据库类内部的辅助逻辑。 */
  #findActiveByConcurrencyKey(concurrencyKey: string): TaskRecord | null {
    const row = this.#client
      .prepare(
        `SELECT ${TASK_COLUMNS} FROM tasks
         WHERE concurrency_key = ? AND status IN ('pending', 'running') LIMIT 1`,
      )
      .get(concurrencyKey) as TaskRow | undefined;
    return row ? taskFromRow(row) : null;
  }

  /** 执行数据库组件对外暴露的操作。 */
  public get(taskId: TaskId): TaskRecord | null {
    const row = this.#client
      .prepare(`SELECT ${TASK_COLUMNS} FROM tasks WHERE id = ?`)
      .get(taskId) as TaskRow | undefined;
    return row ? taskFromRow(row) : null;
  }

  /** 执行数据库组件对外暴露的操作。 */
  public list(filter: TaskListFilter): readonly TaskRecord[] {
    const conditions: string[] = filter.taskType ? [] : ['parent_task_id IS NULL'];
    const parameters: unknown[] = [];
    if (filter.statuses && filter.statuses.length > 0) {
      const valid = new Set<TaskStatus>(['pending', 'running', 'succeeded', 'failed', 'cancelled']);
      if (filter.statuses.some((status) => !valid.has(status))) {
        throw new TypeError('Task status filter is invalid.');
      }
      conditions.push(`status IN (${filter.statuses.map(() => '?').join(', ')})`);
      parameters.push(...filter.statuses);
    }
    if (filter.taskType) {
      conditions.push('task_type = ?');
      parameters.push(filter.taskType);
    }
    const limit = filter.limit ?? 100;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1_000) {
      throw new TypeError('Task list limit is invalid.');
    }
    const offset = filter.offset ?? 0;
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new TypeError('Task list offset is invalid.');
    }
    const rows = this.#client
      .prepare(
        `SELECT ${TASK_COLUMNS} FROM tasks
         ${conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''}
         ORDER BY ${filter.order === 'finished_desc' ? 'finished_at' : 'created_at'} DESC, id ASC LIMIT ? OFFSET ?`,
      )
      .all(...parameters, limit, offset) as TaskRow[];
    return rows.map(taskFromRow);
  }

  /** 执行数据库组件对外暴露的操作。 */
  public count(filter: Omit<TaskListFilter, 'limit' | 'offset'>): number {
    const conditions: string[] = filter.taskType ? [] : ['parent_task_id IS NULL'];
    const parameters: unknown[] = [];
    if (filter.statuses && filter.statuses.length > 0) {
      const valid = new Set<TaskStatus>(['pending', 'running', 'succeeded', 'failed', 'cancelled']);
      if (filter.statuses.some((status) => !valid.has(status))) {
        throw new TypeError('Task status filter is invalid.');
      }
      conditions.push(`status IN (${filter.statuses.map(() => '?').join(', ')})`);
      parameters.push(...filter.statuses);
    }
    if (filter.taskType) {
      conditions.push('task_type = ?');
      parameters.push(filter.taskType);
    }
    const row = this.#client
      .prepare<unknown[], { readonly total: number }>(
        `SELECT COUNT(*) AS total FROM tasks
         ${conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''}`,
      )
      .get(...parameters) as { readonly total: number };
    return row.total;
  }

  /** 工作台只统计待处理和失败的根任务，保持与队列完整摘要相同的父子任务口径。 */
  public dashboardCounts(): Pick<TaskQueueSummary, 'pending' | 'failed'> {
    // 与根任务局部索引保持同一谓词，避免为两个计数读取已结束的补采历史。
    return this.#client
      .prepare(
        `SELECT COUNT(*) FILTER (WHERE status = 'pending') AS pending,
                COUNT(*) FILTER (WHERE status = 'failed') AS failed
         FROM tasks
         WHERE status IN ('pending', 'failed') AND parent_task_id IS NULL`,
      )
      .get() as Pick<TaskQueueSummary, 'pending' | 'failed'>;
  }

  /** 汇总所有根任务状态、过期租约和最长等待时间。 */
  public summary(now: UtcInstant): TaskQueueSummary {
    const row = this.#client
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
           COALESCE(SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END), 0) AS running,
           COALESCE(SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END), 0) AS succeeded,
           COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed,
           COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled,
           COALESCE(SUM(CASE WHEN status = 'running' AND lease_expires_at <= ? THEN 1 ELSE 0 END), 0)
             AS expired_leases,
           MIN(CASE WHEN status = 'pending' THEN created_at END) AS oldest_pending_at
         FROM tasks WHERE parent_task_id IS NULL`,
      )
      .get(now) as QueueSummaryRow;
    return {
      pending: row.pending,
      running: row.running,
      succeeded: row.succeeded,
      failed: row.failed,
      cancelled: row.cancelled,
      expiredLeases: row.expired_leases,
      oldestPendingAgeMs:
        row.oldest_pending_at === null ? null : Math.max(0, now - row.oldest_pending_at),
    };
  }

  /** 处理数据库类内部的辅助逻辑。 */
  #recoverExpiredInside(now: UtcInstant): {
    readonly recovered: number;
    readonly exhausted: number;
  } {
    // 1、维护进程持有写保护时暂缓租约恢复，避免空闲维护被普通轮询写入打断。
    if (isSqliteMaintenanceActive(this.#client)) return { recovered: 0, exhausted: 0 };
    this.#client
      .prepare(
        `UPDATE tasks SET status = 'cancelled', finished_at = ?, lease_owner = NULL,
           lease_expires_at = NULL, last_heartbeat_at = NULL,
           error_category = 'cancelled', error_summary = 'Cancellation recovered after lease expiry.'
         WHERE status = 'running' AND lease_expires_at <= ? AND cancel_requested_at IS NOT NULL`,
      )
      .run(now, now);
    // 2、只读取已过期执行，按系统配置和最近手动重试起点判断本轮预算。
    const expired = this.#client
      .prepare(
        `SELECT id, task_type, private_state, public_state FROM tasks
         WHERE status = 'running' AND lease_expires_at <= ? AND cancel_requested_at IS NULL`,
      )
      .all(now) as Pick<TaskRow, 'id' | 'task_type' | 'private_state' | 'public_state'>[];
    let recovered = 0;
    let exhausted = 0;
    for (const task of expired) {
      const limit = this.#maxAttemptsFor(task.task_type);
      if (!Number.isSafeInteger(limit) || limit < 1)
        throw new TypeError('Invalid task attempt limit.');
      const atLimit = this.attemptsInCurrentRound(parseId(task.id, 'Task')) >= limit;
      const payload: unknown = JSON.parse(task.private_state);
      const checkpoint: unknown =
        task.public_state === null ? undefined : JSON.parse(task.public_state);
      const resume = atLimit
        ? payload
        : (this.recoverPayload?.(task.task_type, payload, checkpoint) ?? payload);
      const reason = atLimit ? null : this.retryBlockReason?.(task.task_type, resume);
      if (atLimit || reason) {
        exhausted += this.#client
          .prepare(
            `UPDATE tasks SET status = 'failed', finished_at = ?, lease_owner = NULL,
             lease_expires_at = NULL, last_heartbeat_at = NULL,
             error_category = ?, error_summary = ?
             WHERE id = ?`,
          )
          .run(
            now,
            reason ? 'invalid_config' : 'permanent',
            reason ?? 'Lease expired after final attempt.',
            task.id,
          ).changes;
      } else {
        recovered += this.#requeue(task.id, now, resume === payload ? undefined : resume);
      }
    }
    return { recovered, exhausted };
  }

  /** 调用方持有写事务并已校验领取条件；仅把当前执行字段重置为空。 */
  #requeue(taskId: string, availableAt: UtcInstant, resume: unknown): number {
    if (resume !== undefined) {
      this.#client
        .prepare('UPDATE tasks SET private_state = ? WHERE id = ?')
        .run(canonicalJson(resume), taskId);
      // 更新触发器投影单来源；多来源恢复输入仍按首个来源建立诊断索引。
      this.#client
        .prepare(
          `UPDATE tasks SET source_id = json_extract(private_state, '$.sourceIds[0]')
         WHERE id = ? AND source_id IS NULL AND json_type(private_state, '$.sourceIds[0]') = 'text'`,
        )
        .run(taskId);
    }
    return this.#client
      .prepare(
        `UPDATE tasks SET status = 'pending', available_at = ?,
         lease_owner = NULL, lease_expires_at = NULL, last_heartbeat_at = NULL,
         started_at = NULL, finished_at = NULL, cancel_requested_at = NULL,
         error_category = NULL, error_summary = NULL, public_state = NULL
         WHERE id = ?`,
      )
      .run(availableAt, taskId).changes;
  }

  /** 手动重试日志提供本轮起点，累计次数持续用于执行身份和审计。 */
  public attemptsInCurrentRound(taskId: TaskId): number {
    const row = this.#client
      .prepare(
        `SELECT attempt_count - COALESCE(
      (SELECT MAX(attempt_count) FROM task_retry_logs WHERE task_id = tasks.id), 0
    ) AS attempts FROM tasks WHERE id = ?`,
      )
      .get(taskId) as { attempts: number } | undefined;
    if (!row) throw new TypeError('Task was not found.');
    return row.attempts;
  }

  /** 执行数据库组件对外暴露的操作。 */
  /** 中央服务取得排他所有权后撤销旧代次的全部执行，禁止旧进程在恢复窗口继续提交。 */
  public revokePreviousExecutions(now: UtcInstant): void {
    this.#client
      .transaction(() => {
        this.#client
          .prepare(
            "UPDATE tasks SET lease_expires_at = ? WHERE status = 'running' AND lease_owner IS NOT NULL",
          )
          .run(now - 1);
        this.#recoverExpiredInside(now);
      })
      .immediate();
  }

  public recoverExpired(now: UtcInstant): {
    readonly recovered: number;
    readonly exhausted: number;
  } {
    // 1、先读维护标记，避免 VACUUM 持有写锁时阻塞主 Worker；事务内仍再次校验。
    if (isSqliteMaintenanceActive(this.#client) || !this.#expired.get(now))
      return { recovered: 0, exhausted: 0 };
    try {
      return this.#recoveryTransaction(now);
    } catch (error) {
      if (isSqliteMaintenanceActive(this.#client)) return { recovered: 0, exhausted: 0 };
      throw error;
    }
  }

  /** 连接内写入和其他连接提交分别计数。连接更换时不能沿用旧计数。 */
  public activity(): { revision: string; active: boolean } {
    const row = this.#client
      .prepare(
        `SELECT data_version AS external, total_changes() AS local,
       EXISTS(SELECT 1 FROM tasks WHERE status IN ('pending','running')) AS active
       FROM pragma_data_version`,
      )
      .get() as { external: number; local: number; active: number };
    return {
      revision: [this.#connectionId, row.external, row.local].join('.'),
      active: row.active === 1,
    };
  }

  /** 每轮读取一次到期类型；CLI 指定根任务时只检查其自身及后代。 */
  public readyTaskTypes(
    types: readonly string[],
    now: UtcInstant,
    rootTaskIds?: readonly string[],
  ): ReadonlySet<string> | undefined {
    if (isSqliteMaintenanceActive(this.#client)) return new Set();
    // 过期任务可能在本轮重新入队，交给原领取事务恢复后再按优先级选取。
    if (this.#expired.get(now)) return undefined;
    const roots = rootTaskIds ? JSON.stringify(rootTaskIds) : null;
    return new Set(this.#readyTypes.all(JSON.stringify(types), now, roots, roots) as string[]);
  }

  /** 写事务内重新选择任务，即使同轮其他执行者已领取也不会重复分派。 */
  #claimInside(input: {
    readonly rootTaskIds?: readonly string[];
    readonly taskType: string;
    readonly workerId: string;
    readonly now: UtcInstant;
    readonly leaseDurationMsFor: (taskType: string) => number;
  }): TaskRecord | null {
    // 1、维护保护与领取位于同一写事务，防止空闲检查后又领取新任务。
    if (isSqliteMaintenanceActive(this.#client)) return null;
    if (this.#expired.get(input.now)) this.#recoverExpiredInside(input.now);
    const roots = input.rootTaskIds ? JSON.stringify(input.rootTaskIds) : null;
    const candidate = this.#client
      .prepare(
        `SELECT id, task_type FROM tasks
         WHERE task_type = ? AND status = 'pending' AND available_at <= ?
         AND ${CLAIM_SCOPE}
         ORDER BY priority DESC, available_at ASC, created_at ASC, id ASC LIMIT 1`,
      )
      .get(input.taskType, input.now, roots, roots) as
      { readonly id: string; readonly task_type: string } | undefined;
    if (!candidate) return null;
    const leaseDurationMs = input.leaseDurationMsFor(candidate.task_type);
    if (!Number.isSafeInteger(leaseDurationMs) || leaseDurationMs < 1_000) {
      throw new TypeError(`Invalid lease duration for task type: ${candidate.task_type}`);
    }
    const row = this.#client
      .prepare(
        `UPDATE tasks SET status = 'running', lease_owner = ?, lease_expires_at = ?,
           last_heartbeat_at = ?, attempt_count = attempt_count + 1,
           started_at = COALESCE(started_at, ?), error_category = NULL, error_summary = NULL
         WHERE id = ? AND status = 'pending'
         RETURNING ${TASK_COLUMNS}`,
      )
      .get(input.workerId, input.now + leaseDurationMs, input.now, input.now, candidate.id) as
      TaskRow | undefined;
    return row ? taskFromRow(row) : null;
  }

  /** 执行数据库组件对外暴露的操作。 */
  public claim(input: {
    readonly rootTaskIds?: readonly string[];
    readonly taskType: string;
    readonly workerId: string;
    readonly now: UtcInstant;
    readonly leaseDurationMsFor: (taskType: string) => number;
  }): TaskRecord | null {
    // 1、维护期间直接暂停领取；再次检查覆盖读标记与获取写锁之间的竞态。
    if (isSqliteMaintenanceActive(this.#client)) return null;
    try {
      return this.#claimTransaction(input);
    } catch (error) {
      if (isSqliteMaintenanceActive(this.#client)) return null;
      throw error;
    }
  }

  /** 执行数据库组件对外暴露的操作。 */
  public heartbeat(input: {
    readonly taskId: TaskId;
    readonly workerId: string;
    readonly now: UtcInstant;
    readonly leaseDurationMs: number;
  }): HeartbeatResult {
    const row = this.#client
      .prepare(
        `UPDATE tasks SET lease_expires_at = ?, last_heartbeat_at = ?
         WHERE id = ? AND status = 'running' AND lease_owner = ? AND lease_expires_at > ?
         RETURNING cancel_requested_at`,
      )
      .get(
        input.now + input.leaseDurationMs,
        input.now,
        input.taskId,
        input.workerId,
        input.now,
      ) as { readonly cancel_requested_at: number | null } | undefined;
    return {
      ownsLease: Boolean(row),
      cancelRequested: row ? row.cancel_requested_at !== null : false,
    };
  }

  /** 执行数据库组件对外暴露的操作。 */
  public checkpoint(
    taskId: TaskId,
    workerId: string,
    attempt: number,
    now: UtcInstant,
    result: unknown,
  ): boolean {
    return (
      this.#saveProgress.run(JSON.stringify(result), taskId, workerId, attempt, now).changes === 1
    );
  }

  /** 完成任务时替换进度摘要。 */
  public complete(
    taskId: TaskId,
    workerId: string,
    finishedAt: UtcInstant,
    result: unknown = null,
    options: { readonly allowRequestedCancellation?: boolean } = {},
  ): boolean {
    return (
      this.#client
        .prepare(
          `UPDATE tasks SET status = 'succeeded', finished_at = ?, public_state = ?, lease_owner = NULL,
             lease_expires_at = NULL, last_heartbeat_at = NULL
           WHERE id = ? AND status = 'running' AND lease_owner = ?
             AND (? = 1 OR cancel_requested_at IS NULL) AND lease_expires_at > ?`,
        )
        .run(
          finishedAt,
          canonicalJson(result),
          taskId,
          workerId,
          options.allowRequestedCancellation === true ? 1 : 0,
          finishedAt,
        ).changes === 1
    );
  }

  /** 自动重试原子转移恢复输入并清空本次执行状态，旧失败由 Worker 日志记录。 */
  public reschedule(input: Parameters<TaskQueue['reschedule']>[0]): boolean {
    return this.#client
      .transaction(() => {
        const task = this.get(input.taskId);
        if (
          task?.status !== 'running' ||
          task.leaseOwner !== input.workerId ||
          (task.leaseExpiresAt ?? 0) <= input.occurredAt ||
          task.cancelRequestedAt !== null
        )
          return false;
        const payload =
          input.retryPayload?.(
            task.payload,
            input.result === undefined ? task.result : input.result,
          ) ?? task.payload;
        // 退避期间无需再请求已禁用来源。保留最后检查点供重新启用后手动恢复。
        const reason = this.retryBlockReason?.(task.taskType, payload);
        if (reason) {
          this.fail({
            taskId: input.taskId,
            workerId: input.workerId,
            finishedAt: input.occurredAt,
            category: 'invalid_config',
            summary: reason,
            result: input.result,
          });
          return false;
        }
        return (
          this.#requeue(
            input.taskId,
            input.availableAt,
            payload === task.payload ? undefined : payload,
          ) === 1
        );
      })
      .immediate();
  }

  /** 执行数据库组件对外暴露的操作。 */
  public fail(input: {
    readonly result?: unknown;
    readonly taskId: TaskId;
    readonly workerId: string;
    readonly finishedAt: UtcInstant;
    readonly category: TaskErrorCategory;
    readonly summary: string;
  }): boolean {
    return (
      this.#client
        .prepare(
          `UPDATE tasks SET status = 'failed', finished_at = ?, lease_owner = NULL,
             lease_expires_at = NULL, last_heartbeat_at = NULL,
             error_category = ?, error_summary = ?, public_state = COALESCE(?, public_state)
           WHERE id = ? AND status = 'running' AND lease_owner = ? AND lease_expires_at > ?`,
        )
        .run(
          input.finishedAt,
          input.category,
          input.summary,
          input.result === undefined ? null : canonicalJson(input.result),
          input.taskId,
          input.workerId,
          input.finishedAt,
        ).changes === 1
    );
  }

  /** 执行数据库组件对外暴露的操作。 */
  public markCancelled(taskId: TaskId, workerId: string, finishedAt: UtcInstant): boolean {
    return (
      this.#client
        .prepare(
          `UPDATE tasks SET status = 'cancelled', finished_at = ?, lease_owner = NULL,
             lease_expires_at = NULL, last_heartbeat_at = NULL,
             error_category = 'cancelled', error_summary = 'Task was cancelled.'
           WHERE id = ? AND status = 'running' AND lease_owner = ? AND lease_expires_at > ?`,
        )
        .run(finishedAt, taskId, workerId, finishedAt).changes === 1
    );
  }

  /** 处理数据库类内部的辅助逻辑。 */
  #cancelInside(taskId: TaskId, requestedAt: UtcInstant): CancelTaskResult {
    const task = this.get(taskId);
    if (!task) return { kind: 'not_found' };
    if (task.status === 'cancelled') return { kind: 'already_cancelled', task };
    if (task.status === 'pending') {
      this.#client
        .prepare(
          `UPDATE tasks SET status = 'cancelled', cancel_requested_at = ?, finished_at = ?,
             error_category = 'cancelled', error_summary = 'Task was cancelled before execution.'
           WHERE id = ? AND status = 'pending'`,
        )
        .run(requestedAt, requestedAt, taskId);
      const cancelled = this.get(taskId);
      if (!cancelled) throw new Error('Cancelled task disappeared.');
      return { kind: 'cancelled', task: cancelled };
    }
    if (task.status === 'running') {
      this.#client
        .prepare(
          `UPDATE tasks SET cancel_requested_at = ?
           WHERE id = ? AND status = 'running' AND cancel_requested_at IS NULL`,
        )
        .run(requestedAt, taskId);
      const requested = this.get(taskId);
      if (!requested) throw new Error('Cancellation-requested task disappeared.');
      return { kind: 'cancel_requested', task: requested };
    }
    return { kind: 'not_cancellable', task };
  }

  /** 执行数据库组件对外暴露的操作。 */
  public cancel(taskId: TaskId, requestedAt: UtcInstant): CancelTaskResult {
    return this.#cancelTransaction(taskId, requestedAt);
  }

  /** 执行数据库组件对外暴露的操作。 */
  public upsertSchedule(input: PersistedScheduleInput): ScheduleRecord {
    // 1、配置与下一次触发进度同事务更新；重复装配不得推进已有 occurrence。
    return this.#client
      .transaction(() => {
        const key = periodicConfigPrefix + input.scheduleKey;
        const existing = this.#client
          .prepare('SELECT value_json FROM application_settings WHERE key = ?')
          .get(key) as { value_json: string } | undefined;
        const previous = existing ? (JSON.parse(existing.value_json) as ScheduleRow) : undefined;
        const payload = canonicalJson(input.payload);
        // 重新启用按当前时间安排下次执行。持续启用时保留游标，允许重启后补跑最近一次。
        const resetNextRun =
          previous?.task_type !== input.taskType ||
          (previous.enabled === 0 && input.enabled) ||
          previous.payload_json !== payload ||
          previous.cron_expression !== input.cronExpression ||
          previous.timezone !== input.timezone;
        // 对账计算的候选时间随当前时间变化，配置未变时保留原执行游标和更新时间。
        const enabled = input.enabled ? 1 : 0;
        if (!resetNextRun && previous.enabled === enabled) return scheduleFromRow(previous);
        const row: ScheduleRow = {
          id: previous?.id ?? input.id,
          schedule_key: input.scheduleKey,
          task_type: input.taskType,
          payload_json: payload,
          cron_expression: input.cronExpression,
          timezone: input.timezone,
          enabled,
          next_run_at: resetNextRun ? input.nextRunAt : previous.next_run_at,
          last_enqueued_at: previous?.last_enqueued_at ?? null,
          created_at: previous?.created_at ?? input.now,
          updated_at: input.now,
        };
        this.#client
          .prepare(
            `INSERT INTO application_settings (key, value_json, schema_version, updated_at)
        VALUES (?, ?, 'task-periodic@v1', ?) ON CONFLICT(key) DO UPDATE SET
        value_json = excluded.value_json, schema_version = excluded.schema_version, updated_at = excluded.updated_at`,
          )
          .run(key, canonicalJson(row), input.now);
        return scheduleFromRow(row);
      })
      .immediate();
  }

  /** 由业务对账周期配置；前缀按字面匹配，不把用户输入解释成 LIKE 模式。 */
  public listSchedules(prefix: string): readonly ScheduleRecord[] {
    return (
      this.#client
        .prepare(
          `SELECT ${SCHEDULE_COLUMNS} FROM ${periodicConfigProjection} WHERE substr(schedule_key,1,?)=? ORDER BY schedule_key`,
        )
        .all(prefix.length, prefix) as ScheduleRow[]
    ).map(scheduleFromRow);
  }

  public dueSchedules(now: UtcInstant, limit: number): readonly ScheduleRecord[] {
    const rows = this.#client
      .prepare(
        `SELECT ${SCHEDULE_COLUMNS} FROM ${periodicConfigProjection}
         WHERE enabled = 1 AND next_run_at <= ?
         ORDER BY next_run_at ASC, id ASC LIMIT ?`,
      )
      .all(now, limit) as ScheduleRow[];
    return rows.map(scheduleFromRow);
  }

  /** 处理数据库类内部的辅助逻辑。 */
  #commitScheduleOccurrenceInside(input: {
    readonly scheduleId: string;
    readonly expectedNextRunAt: UtcInstant;
    readonly occurrenceAt: UtcInstant;
    readonly nextRunAt: UtcInstant;
    readonly task: PersistedTaskInput;
    readonly now: UtcInstant;
  }): EnqueueTaskResult | null {
    // 1、维护期间保留到期调度，结束后按原错过周期策略只补一次。
    if (isSqliteMaintenanceActive(this.#client)) return null;
    const schedule = this.#client
      .prepare(
        `SELECT setting_key, next_run_at FROM ${periodicConfigProjection} WHERE id = ? AND enabled = 1`,
      )
      .get(input.scheduleId) as
      { readonly setting_key: string; readonly next_run_at: number } | undefined;
    if (schedule?.next_run_at !== input.expectedNextRunAt) return null;

    let result: EnqueueTaskResult;
    try {
      result = { kind: 'enqueued', task: this.#insert(input.task) };
    } catch (error) {
      result = this.#resolveInsertConflict(input.task, error);
    }
    this.#client
      .prepare(
        `UPDATE application_settings SET value_json = json_set(value_json, '$.next_run_at', ?, '$.last_enqueued_at', ?, '$.updated_at', ?), updated_at = ?
         WHERE key = ? AND json_extract(value_json, '$.next_run_at') = ?`,
      )
      .run(
        input.nextRunAt,
        input.occurrenceAt,
        input.now,
        input.now,
        schedule.setting_key,
        input.expectedNextRunAt,
      );
    return result;
  }

  /** 执行数据库组件对外暴露的操作。 */
  public commitScheduleOccurrence(input: {
    readonly scheduleId: string;
    readonly expectedNextRunAt: UtcInstant;
    readonly occurrenceAt: UtcInstant;
    readonly nextRunAt: UtcInstant;
    readonly task: PersistedTaskInput;
    readonly now: UtcInstant;
  }): EnqueueTaskResult | null {
    // 1、维护期间保留调度游标，下次循环再提交本次 occurrence。
    if (isSqliteMaintenanceActive(this.#client)) return null;
    try {
      return this.#scheduleTransaction(input);
    } catch (error) {
      if (isSqliteMaintenanceActive(this.#client)) return null;
      throw error;
    }
  }
}
