import { sanitizeAgentErrorSummary } from '../agent/errors.js';
import { currentModelMessage } from '../agent/message-context.js';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import {
  modelRequestRecordSchema,
  modelBillingSchema,
  type ModelBilling,
  type ModelRequestRecord,
} from '../contracts/model-usage.js';
import type {
  ModelPricingScope,
  ModelRepricingUpdate,
  UnpricedModelRequest,
} from '../usage/repricing.js';

/** 请求字段一一映射到列；单价快照独立 JSON，不重复存整份账单。 */
const fields = {
  requestedAt: 'requested_at',
  application: 'application',
  provider: 'provider',
  model: 'model',
  statusCode: 'status_code',
  transportError: 'transport_error',
  durationMs: 'duration_ms',
  firstTokenMs: 'first_token_ms',
  inputTokens: 'input_tokens',
  outputTokens: 'output_tokens',
  uncachedInputTokens: 'uncached_input_tokens',
  cacheReadTokens: 'cache_read_tokens',
  cacheWriteTokens: 'cache_write_tokens',
  cacheWrite5mTokens: 'cache_write_5m_tokens',
  cacheWrite1hTokens: 'cache_write_1h_tokens',
  inputCostMicros: 'input_cost_micros',
  outputCostMicros: 'output_cost_micros',
  cacheReadCostMicros: 'cache_read_cost_micros',
  cacheWriteCostMicros: 'cache_write_cost_micros',
  cacheWrite5mCostMicros: 'cache_write_5m_cost_micros',
  cacheWrite1hCostMicros: 'cache_write_1h_cost_micros',
  totalCostMicros: 'total_cost_micros',
  currency: 'currency',
  pricingVersion: 'pricing_version',
  period: 'period',
  precision: 'precision',
} as const;
const fieldEntries = Object.entries(fields);
const repricingFields = [
  'inputCostMicros',
  'outputCostMicros',
  'cacheReadCostMicros',
  'cacheWriteCostMicros',
  'cacheWrite5mCostMicros',
  'cacheWrite1hCostMicros',
  'totalCostMicros',
  'pricingVersion',
  'period',
  'precision',
] as const;
const repricingGuardFields = [
  'requestedAt',
  'model',
  'currency',
  'inputTokens',
  'outputTokens',
  'uncachedInputTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'cacheWrite5mTokens',
  'cacheWrite1hTokens',
] as const;
const requestRowSchema = z.record(z.string(), z.unknown());

/** 从数据库边界重建已校验账单，生成速度由输出量与有效生成时间计算。 */
export function readModelRequest(
  value: unknown,
): ModelRequestRecord & { agentRunId: string | null; agentKey: string } {
  const row = requestRowSchema.parse(value);
  const values = Object.fromEntries(
    fieldEntries.map(([key, column]) => [
      key,
      row[column] == null && (key === 'application' || key === 'provider')
        ? undefined
        : row[column],
    ]),
  );
  const record = modelRequestRecordSchema.parse({
    id: row.id,
    state: row.state,
    billing: {
      ...values,
      requestId: row.id,
      ...(row.failure_reason == null ? {} : { failureReason: row.failure_reason }),
      rates:
        row.rates_json == null ? null : (JSON.parse(z.string().parse(row.rates_json)) as unknown),
    },
  });
  const { billing } = record;
  const generation = (billing.durationMs ?? 0) - (billing.firstTokenMs ?? 0);
  billing.outputTokensPerSecond ??=
    billing.firstTokenMs != null && billing.outputTokens != null && generation > 0
      ? (billing.outputTokens * 1000) / generation
      : null;
  return {
    ...record,
    agentRunId: z.string().nullable().parse(row.agent_run_id),
    agentKey: z.string().parse(row.agent_key),
  };
}

/** 独立账本仓储；写入事务不包含网络，重复结束通知不产生新记录。 */
export class SqliteModelRequestRepository {
  public constructor(private readonly client: Database.Database) {}
  /** 仅查找具备非零用量但仍未形成总价的请求；作用域比较与定价身份一样忽略模型大小写。 */
  public listUnpriced(scope?: ModelPricingScope): UnpricedModelRequest[] {
    const conditions = [
      "request.precision = 'unpriced'",
      'request.total_cost_micros IS NULL',
      `(COALESCE(request.input_tokens, 0) > 0 OR COALESCE(request.output_tokens, 0) > 0
        OR COALESCE(request.cache_read_tokens, 0) > 0 OR COALESCE(request.cache_write_tokens, 0) > 0)`,
    ];
    const args: string[] = [];
    if (scope) {
      conditions.push(
        'request.provider = ? COLLATE NOCASE',
        'request.model = ? COLLATE NOCASE',
        'request.currency = ?',
      );
      args.push(scope.provider, scope.model, scope.currency);
    }
    return this.client
      .prepare(
        `SELECT request.* FROM model_requests request WHERE ${conditions.join(' AND ')}
         ORDER BY request.requested_at,request.rowid`,
      )
      .all(...args)
      .map((row) => readModelRequest(row));
  }

  /** 条件更新价格字段，并在同一事务内按请求账本刷新受影响 Agent 的成本与价格版本。 */
  public applyRepricing(updates: readonly ModelRepricingUpdate[]): number {
    if (!updates.length) return 0;
    return this.client
      .transaction(() => {
        const statement = this.client.prepare(
          `UPDATE model_requests SET ${repricingFields.map((key) => `${fields[key]} = ?`).join(', ')}, rates_json = ?
           WHERE id = ? AND precision = 'unpriced' AND total_cost_micros IS NULL
             AND ${repricingGuardFields.map((key) => `${fields[key]} IS ?`).join(' AND ')}`,
        );
        const runIds = new Set<string>();
        let updated = 0;
        for (const request of updates) {
          const billing = modelBillingSchema.parse(request.billing);
          const result = statement.run(
            ...repricingFields.map((key) => billing[key] ?? null),
            billing.rates === null ? null : JSON.stringify(billing.rates),
            request.id,
            ...repricingGuardFields.map((key) => billing[key] ?? null),
          );
          updated += result.changes;
          if (result.changes && request.agentRunId) runIds.add(request.agentRunId);
        }
        for (const id of runIds) this.#refreshRunPricing(id);
        return updated;
      })
      .immediate();
  }

  /** 无用量失败请求不使运行合计未知，与 Runner 的运行级汇总规则保持一致。 */
  #refreshRunPricing(id: string): void {
    const calls = this.listForRun(id);
    if (!calls.length) return;
    const hasUnpricedUsage = calls.some(
      (call) =>
        call.totalCostMicros === null &&
        (call.inputTokens ?? 0) +
          (call.outputTokens ?? 0) +
          (call.cacheReadTokens ?? 0) +
          (call.cacheWriteTokens ?? 0) >
          0,
    );
    const estimatedCostMicros = hasUnpricedUsage
      ? null
      : calls.reduce((total, call) => total + (call.totalCostMicros ?? 0), 0);
    const pricingVersion = [...new Set(calls.map((call) => call.pricingVersion))].join(',');
    this.client
      .prepare('UPDATE agent_runs SET estimated_cost_micros = ?, pricing_version = ? WHERE id = ?')
      .run(estimatedCostMicros, pricingVersion, id);
  }

  public listForRun(id: string): ModelBilling[] {
    return this.client
      .prepare(
        "SELECT request.*, json_extract(diagnostic.payload_json,'$.failureReason') AS failure_reason FROM model_requests request LEFT JOIN events diagnostic ON diagnostic.stream_type='model_request' AND diagnostic.stream_id=request.id AND diagnostic.sequence_no=1 AND diagnostic.event_type='model.request.failure' WHERE request.agent_run_id=? ORDER BY request.requested_at,request.rowid",
      )
      .all(id)
      .map((row) => readModelRequest(row).billing);
  }
  /** 请求与脱敏诊断同事务落库，重复用量更新不清除先前诊断。 */
  public save(agentRunId: string, input: ModelRequestRecord): void {
    this.client
      .transaction(() => {
        this.#save(agentRunId, input);
      })
      .immediate();
  }
  /** 直接模型调用只保存业务标识和消息关联，不要求创建 Agent 运行。 */
  public saveStandalone(agentKey: string, input: ModelRequestRecord): void {
    this.client
      .transaction(() => {
        this.#save(null, input, agentKey);
      })
      .immediate();
  }
  #save(agentRunId: string | null, input: ModelRequestRecord, standaloneAgentKey?: string): void {
    const record = modelRequestRecordSchema.parse(input);
    if (record.billing.requestId && record.billing.requestId !== record.id)
      throw new TypeError('Request ID mismatch.');
    const columns = [...Object.values(fields), 'rates_json'];
    const entries = Object.keys(fields) as (keyof typeof fields)[];
    const values = [
      ...entries.map((key) => record.billing[key] ?? null),
      record.billing.rates === null ? null : JSON.stringify(record.billing.rates),
    ];
    // 1、开始时从仍存在的运行取得 Agent 快照；完成后允许原运行被清理，关联不复活。
    const existing = this.client
      .prepare('SELECT agent_run_id, agent_key, state FROM model_requests WHERE id = ?')
      .get(record.id) as
      { agent_run_id: string | null; agent_key: string; state: string } | undefined;
    if (existing?.agent_run_id && existing.agent_run_id !== agentRunId)
      throw new TypeError('Request belongs to another run.');
    if (existing?.state === 'completed' && record.state === 'running') return;
    const agent =
      existing?.agent_key ??
      standaloneAgentKey ??
      this.client.prepare('SELECT agent_key FROM agent_runs WHERE id = ?').pluck().get(agentRunId);
    const agentKey = z.string().parse(agent);
    // 2、SQL 参数仅绑定数据；列名来自静态映射。请求身份、所属运行和 Agent 快照不可覆写。
    this.client
      .prepare(
        `INSERT INTO model_requests (id, agent_run_id, agent_key, state, ai_message_id, ${columns.join(',')})
      VALUES (?, ?, ?, ?, ?, ${columns.map(() => '?').join(',')})
      ON CONFLICT(id) DO UPDATE SET state = excluded.state, ${columns.map((column) => `${column} = excluded.${column}`).join(',')}`,
      )
      .run(
        record.id,
        existing ? existing.agent_run_id : agentRunId,
        agentKey,
        record.state,
        currentModelMessage() === null
          ? null
          : (this.client
              .prepare('SELECT id FROM ai_messages WHERE id=?')
              .pluck()
              .get(currentModelMessage()) ?? null),
        ...values,
      );
    // 独立来源随账单保留，消息删除后仍可与运行被清理的请求区分。
    if (!existing && standaloneAgentKey !== undefined) {
      this.client
        .prepare(
          "INSERT INTO events(id,stream_type,stream_id,sequence_no,event_type,payload_json,occurred_at) VALUES(?,'model_request_origin',?,1,'model.request.standalone','{}',?)",
        )
        .run(`model-request-standalone:${record.id}`, record.id, record.billing.requestedAt);
    }
    if (record.billing.failureReason) {
      const failureReason = sanitizeAgentErrorSummary(record.billing.failureReason);
      this.client
        .prepare(
          "INSERT INTO events(id,stream_type,stream_id,sequence_no,event_type,payload_json,occurred_at) VALUES(?,'model_request',?,1,'model.request.failure',?,?) ON CONFLICT(id) DO UPDATE SET payload_json=excluded.payload_json,occurred_at=excluded.occurred_at",
        )
        .run(
          `model-request-failure:${record.id}`,
          record.id,
          JSON.stringify({ failureReason }),
          record.billing.requestedAt + (record.billing.durationMs ?? 0),
        );
    }
  }
}
