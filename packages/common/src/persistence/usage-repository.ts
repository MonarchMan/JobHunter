import type Database from 'better-sqlite3';
import { z } from 'zod';
import { readModelRequest } from './model-request-repository.js';
import { modelBillingSchema } from '../contracts/model-usage.js';
import type { UsageCall, UsageRepository, UsageScope, UsageMeasure } from '../usage/service.js';

const runStatusSchema = z.object({ run_status: z.string().nullable() });
const dimensionSchema = z.object({
  application: z.string(),
  provider: z.string().nullable(),
  model: z.string(),
  statusCode: z.number().nullable(),
  earliest: z.number(),
});
const measureSchema = modelBillingSchema
  .pick({
    requestedAt: true,
    model: true,
    statusCode: true,
    transportError: true,
    durationMs: true,
    firstTokenMs: true,
    uncachedInputTokens: true,
    inputTokens: true,
    outputTokens: true,
    cacheReadTokens: true,
    cacheWriteTokens: true,
    totalCostMicros: true,
    currency: true,
  })
  .extend({ provider: z.string().nullable(), requestState: z.enum(['running', 'completed']) });

const visible =
  "request.requested_at >= ? AND request.requested_at < ? AND request.transport_error IS NOT 'network'";
const runJoin = 'LEFT JOIN agent_runs run ON run.id = request.agent_run_id';
// 状态筛选与分页共用同一投影；仅直接调用依据自身结果判定，清理过的运行保留原语义。
const usageStatus = `CASE
  WHEN run.status IS NOT NULL THEN run.status
  WHEN NOT EXISTS (SELECT 1 FROM events origin WHERE origin.id = 'model-request-standalone:' || request.id) THEN 'deleted'
  WHEN request.state = 'running' THEN 'running'
  WHEN request.transport_error = 'cancelled' THEN 'cancelled'
  WHEN request.transport_error IS NOT NULL OR request.status_code >= 400 THEN 'failed'
  WHEN request.status_code BETWEEN 200 AND 299 THEN 'succeeded'
  ELSE 'unknown' END`;

/** 统计与分页共用参数化筛选，运行被清理时保留账单。 */
function requestScope({ start, end, filters }: UsageScope): {
  sql: string;
  args: (string | number)[];
} {
  const args: (string | number)[] = [start, end];
  const terms = [visible];
  if (filters?.application) {
    terms.push("COALESCE(request.application,'JobHunter') = ?");
    args.push(filters.application);
  }
  if (filters?.provider) {
    terms.push('request.provider = ?');
    args.push(filters.provider);
  }
  if (filters?.model) {
    terms.push('request.model = ?');
    args.push(filters.model);
  }
  if (filters?.statusCode === 'unknown') terms.push('request.status_code IS NULL');
  else if (filters?.statusCode) {
    terms.push('request.status_code = ?');
    args.push(Number(filters.statusCode));
  }
  if (filters?.status) {
    terms.push(`(${usageStatus}) = ?`);
    args.push(filters.status);
  }
  return {
    sql: `FROM model_requests request ${filters?.status ? runJoin : ''} WHERE ${terms.join(' AND ')}`,
    args,
  };
}

/** 从现有请求快照读取账本；不写数据库，不以运行开始时间截断重试调用。 */
export class SqliteUsageRepository implements UsageRepository {
  public constructor(private readonly client: Database.Database) {}

  public snapshot<T>(end: number, read: (revision: string | null) => T): T {
    // 嵌套事务可能回滚。若账本还有未进入窗口的未来记录，也不能仅凭写入标记复用。
    if (this.client.inTransaction) return read(null);
    return this.client
      .transaction(() => {
        const token = this.client
          .prepare(
            `SELECT data_version || '.' || total_changes() FROM pragma_data_version
         WHERE NOT EXISTS (SELECT 1 FROM model_requests WHERE requested_at >= ?)`,
          )
          .pluck()
          .get(end);
        return read(typeof token === 'string' ? token : null);
      })
      .deferred();
  }

  /** 筛选项与起点忽略业务过滤，按维度去重后交给用例。 */
  public *dimensions(start: number, end: number): Iterable<z.infer<typeof dimensionSchema>> {
    const rows = this.client
      .prepare(
        `SELECT COALESCE(application,'JobHunter') AS application,
      provider,model,status_code AS statusCode,MIN(requested_at) AS earliest
      FROM model_requests request WHERE ${visible} GROUP BY 1,2,3,4`,
      )
      .iterate(start, end);
    for (const row of rows) yield dimensionSchema.parse(row);
  }

  /** 逐行消费数值投影，不在统计路径读取报价 JSON、失败诊断或创建完整请求数组。 */
  public *measures(scope: UsageScope): Iterable<UsageMeasure> {
    const { sql, args } = requestScope(scope);
    const rows = this.client
      .prepare(
        `SELECT request.requested_at AS requestedAt, request.model, request.provider,
       request.state AS requestState, request.status_code AS statusCode, request.transport_error AS transportError,
       request.duration_ms AS durationMs, request.first_token_ms AS firstTokenMs, request.input_tokens AS inputTokens,
       request.output_tokens AS outputTokens, request.uncached_input_tokens AS uncachedInputTokens,
       request.cache_read_tokens AS cacheReadTokens, request.cache_write_tokens AS cacheWriteTokens,
       request.total_cost_micros AS totalCostMicros, request.currency
       ${sql} ORDER BY request.requested_at DESC, request.id`,
      )
      .iterate(...args);
    for (const row of rows) yield measureSchema.parse(row);
  }

  /** 先按索引取当前页 ID，再读取账单、Agent 状态和失败诊断。 */
  public page(scope: UsageScope, offset: number, limit: number): UsageCall[] {
    const { sql, args } = requestScope(scope);
    const rows = this.client
      .prepare(
        `WITH page AS MATERIALIZED (
       SELECT request.id ${sql} ORDER BY request.requested_at DESC, request.id LIMIT ? OFFSET ?
    )
    SELECT request.*, ${usageStatus} AS run_status, json_extract(diagnostic.payload_json,'$.failureReason') AS failure_reason
    FROM page JOIN model_requests request ON request.id = page.id ${runJoin}
    LEFT JOIN events diagnostic ON diagnostic.stream_type='model_request' AND diagnostic.stream_id=request.id AND diagnostic.sequence_no=1 AND diagnostic.event_type='model.request.failure'
    ORDER BY request.requested_at DESC,request.id`,
      )
      .all(...args, limit, offset);
    return rows.map((value) => {
      const row = readModelRequest(value);
      return {
        ...row.billing,
        id: row.id,
        agent: row.agentKey,
        status: runStatusSchema.parse(value).run_status ?? 'deleted',
        requestState: row.state,
      };
    });
  }

  /** 历史汇总不能还原单次请求，只统计缺失明细的运行数。 */
  public legacyRuns(start: number, end: number): number {
    return z
      .number()
      .parse(
        this.client
          .prepare(
            `SELECT count(*) FROM agent_runs run WHERE started_at >= ? AND started_at < ? AND NOT EXISTS (SELECT 1 FROM model_requests request WHERE request.agent_run_id = run.id) AND (COALESCE(input_tokens, 0) > 0 OR COALESCE(output_tokens, 0) > 0)`,
          )
          .pluck()
          .get(start, end),
      );
  }
}
