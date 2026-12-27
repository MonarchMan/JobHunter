import type { AgentRunRecord, AgentRunUsage } from '@jobhunter/common/agent';
import { database } from './fixtures/database.js';
import { describe, expect, it } from 'vitest';
import type { SqliteDatabaseHandle } from '@jobhunter/common/persistence/connection';
import { SqliteAgentRunStore } from '@jobhunter/common/persistence/agent-runs';
import { SqliteTaskRepository } from '../src/persistence/task-repository.js';
import { parseId, utcInstant, contentHash } from '../src/domain/index.js';
import { withTaskExecution } from '../src/tasks/contracts/execution-scope.js';
import { calculateBilling } from './fixtures/calculate-model-billing.js';
import { ModelPriceSettings } from '../src/config/pricing-settings.js';
import { modelBillingSchema, type ModelBilling } from '../src/contracts/model-usage.js';
import { SqliteModelRequestRepository } from '../src/persistence/model-request-repository.js';
import { backfillModelRequestPricing } from '../src/usage/repricing.js';

const nullableBilling = calculateBilling({
  model: 'deepseek-flash',
  baseUrl: 'https://api.deepseek.com',
  requestedAt: Date.parse('2026-10-30T14:00:00Z'),
  currency: 'USD',
  inputTokens: 10,
  outputTokens: 5,
  cacheReadTokens: null,
  cacheWriteTokens: null,
  uncachedInputTokens: null,
});
/** 模拟重复处理同一缓存键，保留每次独立的运行 ID。 */
function complete(
  store: SqliteAgentRunStore,
  id: string,
  output: object,
  finishedAt: number,
): ReturnType<SqliteAgentRunStore['completeSucceeded']> {
  return store.completeSucceeded({
    id,
    cacheKey: 'cache-key',
    output,
    outputHash: contentHash(output),
    usage,
    finishedAt,
  });
}
async function setup(): Promise<{
  readonly handle: SqliteDatabaseHandle;
  readonly store: SqliteAgentRunStore;
  ledger: SqliteModelRequestRepository;
  prices: ModelPriceSettings;
}> {
  const handle = await database();
  return {
    handle,
    ledger: new SqliteModelRequestRepository(handle.client),
    prices: new ModelPriceSettings(handle.dataRoot),
    store: new SqliteAgentRunStore(handle.client),
  };
}

/** 构造测试输入或执行断言的辅助逻辑。 */
function running(id: string, cacheKey = 'cache-key'): AgentRunRecord {
  return {
    id,
    agentKey: 'resume-profile',
    definitionHash: 'a'.repeat(64),
    modelConfigHash: 'a'.repeat(64),
    inputHash: 'b'.repeat(64),
    cacheKey,
    status: 'running',
    output: null,
    outputHash: null,
    errorCategory: null,
    errorSummary: null,
    inputTokens: null,
    outputTokens: null,
    estimatedCostMicros: null,
    costCurrency: 'USD',
    pricingVersion: 'test-v1',
    startedAt: 1,
    finishedAt: null,
  };
}

const usage: AgentRunUsage = {
  inputTokens: 10,
  outputTokens: 5,
  estimatedCostMicros: 12,
  costCurrency: 'USD',
  pricingVersion: 'test-v1',
};

describe('SQLite agent run store', () => {
  it('closes a running Agent and its unfinished request when the final lease expires', async () => {
    const { handle, store } = await setup();
    const queue = new SqliteTaskRepository(handle.client, () => 1);
    const taskId = '018f0000-0000-7000-8000-000000000998';
    handle.client
      .prepare(
        "INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,attempt_count,available_at,created_at,lease_owner,lease_expires_at) VALUES(?,'fixture','{}','running','final-lease',1,0,1,'owner',1000)",
      )
      .run(taskId);
    store.createRunning({
      ...running('interrupted'),
      execution: { taskId: parseId(taskId, 'Task'), stepKey: 'step', resourceKey: 'resource' },
    });
    handle.client.exec(`
      INSERT INTO model_requests(id,agent_run_id,agent_key,state,requested_at,model,status_code,input_tokens,currency,pricing_version,period,precision)
      VALUES('interrupted-http','interrupted','resume-profile','running',5,'fixture',200,12,'USD','unpriced','unknown','unpriced');
    `);

    expect(queue.recoverExpired(utcInstant(999))).toEqual({ recovered: 0, exhausted: 0 });
    expect(store.get('interrupted')?.status).toBe('running');
    expect(queue.recoverExpired(utcInstant(1000))).toEqual({ recovered: 0, exhausted: 1 });
    expect(store.get('interrupted')).toMatchObject({
      status: 'failed',
      errorSummary: '任务执行已结束，Agent 调用中断。',
      finishedAt: 1000,
    });
    expect(
      handle.client
        .prepare(
          "SELECT state, transport_error, status_code, input_tokens FROM model_requests WHERE id='interrupted-http'",
        )
        .get(),
    ).toEqual({
      state: 'completed',
      transport_error: 'cancelled',
      status_code: 200,
      input_tokens: 12,
    });
  });

  it('recovers abandoned calls through central claiming without a duplicated attempt column', async () => {
    const { store, handle } = await setup();
    const taskId = parseId('018f0000-0000-7000-8000-000000000999', 'Task');
    const queue = new SqliteTaskRepository(handle.client);
    handle.client
      .prepare(
        "INSERT INTO tasks(id,task_type,private_state,status,idempotency_key,attempt_count,available_at,created_at) VALUES(?,'fixture','{}','pending','task',0,0,1)",
      )
      .run(taskId);
    const claim = (owner: string, now: number): ReturnType<SqliteTaskRepository['claim']> =>
      queue.claim({
        taskType: 'fixture',
        workerId: owner,
        now: utcInstant(now),
        leaseDurationMsFor: () => 1000,
      });
    expect(claim('owner-1', 1)?.attemptCount).toBe(1);
    const identity = { taskId, owner: 'owner-1', attempt: 1, now: () => 10 };
    withTaskExecution(identity, () => {
      store.createRunning({
        ...running('orphan'),
        execution: { taskId, stepKey: 'step', resourceKey: 'resource' },
      });
    });
    const billing = nullableBilling;
    store.saveModelRequest('orphan', { id: 'orphan-http', state: 'completed', billing });
    store.createRunning({
      ...running('completed', 'success-key'),
      execution: { taskId, stepKey: 'completed-step', resourceKey: 'completed-resource' },
    });
    store.completeSucceeded({
      id: 'completed',
      cacheKey: 'success-key',
      output: { answer: 'preserved' },
      outputHash: 'b'.repeat(64),
      usage,
      finishedAt: 11,
    });
    expect(claim('owner-2', 12)).toBeNull();
    expect(store.get('orphan')?.status).toBe('running');
    expect(withTaskExecution(identity, () => store.restartFailed('cache-key', 13))).toBeNull();
    // 恢复时若遗留记录更新失败，分派身份和 Agent 状态必须一并回滚。
    handle.client.exec(
      "CREATE TEMP TRIGGER reject_agent_recovery BEFORE UPDATE ON agent_runs WHEN NEW.error_summary='任务执行已结束，Agent 调用中断。' BEGIN SELECT RAISE(ABORT,'fixture recovery rejected'); END",
    );
    expect(() => claim('owner-2', 1002)).toThrow('fixture recovery rejected');
    expect(queue.get(taskId)).toMatchObject({
      status: 'running',
      leaseOwner: 'owner-1',
      attemptCount: 1,
    });
    expect(store.get('orphan')?.status).toBe('running');
    handle.client.exec('DROP TRIGGER reject_agent_recovery');
    expect(claim('owner-2', 1002)?.attemptCount).toBe(2);
    expect(store.get('orphan')).toMatchObject({ status: 'failed', errorCategory: 'temporary' });
    expect(store.get('completed')).toMatchObject({
      status: 'succeeded',
      output: { answer: 'preserved' },
    });
    const next = { ...identity, owner: 'owner-2', attempt: 2, now: () => 1003 };
    expect(withTaskExecution(next, () => store.restartFailed('cache-key', 1003))).toMatchObject({
      id: 'orphan',
      inputTokens: 10,
      outputTokens: 5,
      estimatedCostMicros: billing.totalCostMicros,
    });
    expect(() =>
      withTaskExecution(identity, () => complete(store, 'orphan', { answer: 'late' }, 1003)),
    ).toThrow('JOBHUNTER_TASK_EXECUTION_LOST');
    withTaskExecution(next, () => complete(store, 'orphan', { answer: 'recover' }, 1004));
    handle.client.prepare("UPDATE tasks SET status='failed' WHERE id=?").run(taskId);
    expect(store.get('orphan')?.output).toEqual({ answer: 'recover' });
    handle.client.prepare("UPDATE tasks SET status='running' WHERE id=?").run(taskId);
    expect(withTaskExecution(next, () => queue.complete(taskId, 'owner-2', utcInstant(1005)))).toBe(
      true,
    );
    expect(store.get('orphan')?.output).toBeNull();
    expect(store.get('orphan')?.inputTokens).toBe(10);
    expect(handle.client.prepare('SELECT count(*) FROM agent_runs').pluck().get()).toBe(2);
    expect(
      handle.client
        .prepare("SELECT name FROM pragma_table_info('agent_runs') WHERE name='task_attempt'")
        .all(),
    ).toEqual([]);
  });

  it('restarts the original row and appends tool events after previous attempts', async () => {
    const { store, handle } = await setup();
    store.createRunning(running('retry'));
    store.saveToolCall({
      id: 'tool-1',
      agentRunId: 'retry',
      sequenceNo: 0,
      toolKey: 'test',
      inputSummary: {},
      outputSummary: null,
      status: 'failed',
      durationMs: 1,
      errorSummary: 'failed',
    });
    store.completeFailed({
      id: 'retry',
      status: 'failed',
      category: 'temporary',
      summary: 'temporary',
      usage,
      finishedAt: 2,
    });
    expect(store.findSucceeded('cache-key')).toBeNull();
    expect(store.restartFailed('cache-key', 3)?.id).toBe('retry');
    expect(store.restartFailed('cache-key', 4)).toBeNull();
    expect(store.nextToolSequence('retry')).toBe(1);
    expect(store.get('retry')).toMatchObject({
      status: 'running',
      startedAt: 3,
      finishedAt: null,
      errorSummary: null,
    });
    expect(complete(store, 'retry', { ok: true }, 5).kind).toBe('stored');
    expect(store.findSucceeded('cache-key')?.output).toEqual({ ok: true });
    expect(handle.client.prepare('SELECT COUNT(*) FROM agent_runs').pluck().get()).toBe(1);
  });
  it('persists nullable per-request cache details and leaves legacy rows without invented data', async () => {
    const { store, handle } = await setup();
    store.createRunning(running('billing'));
    const billing = nullableBilling;
    store.completeSucceeded({
      id: 'billing',
      cacheKey: 'cache-key',
      output: { ok: true },
      outputHash: 'c'.repeat(64),
      finishedAt: 10,
      usage: { ...usage, estimatedCostMicros: billing.totalCostMicros, billingCalls: [billing] },
    });
    expect(store.get('billing')?.billingCalls).toMatchObject([billing]);
    expect(store.get('billing')?.requestIds).toEqual(['run:billing:0']);
    store.createRunning(running('legacy', 'legacy-cache'));
    expect(
      handle.client
        .prepare('SELECT count(*) FROM model_requests WHERE agent_run_id = ?')
        .pluck()
        .get('legacy'),
    ).toBe(0);
    expect(store.get('legacy')?.billingCalls).toEqual([]);
  });
  it('invalidates a bad success without deleting its audit and allows a new winner', async () => {
    const { store } = await setup();
    store.createRunning(running('invalid'));
    complete(store, 'invalid', { bad: true }, 2);
    store.invalidateSucceeded('invalid');
    expect(store.findSucceeded('cache-key')).toBeNull();
    expect(store.get('invalid')).toMatchObject({
      status: 'failed',
      output: { bad: true },
      inputTokens: 10,
    });
    store.createRunning(running('valid'));
    expect(complete(store, 'valid', { valid: true }, 3).kind).toBe('stored');
  });
  it('resolves concurrent successful completion to the existing cache winner', async () => {
    const { handle, store } = await setup();
    store.createRunning(running('run-one'));
    store.createRunning(running('run-two'));
    complete(store, 'run-one', { winner: 1 }, 2);
    const race = complete(store, 'run-two', { winner: 2 }, 3);

    expect(race).toMatchObject({ kind: 'race', record: { id: 'run-one', output: { winner: 1 } } });
    expect(
      handle.client
        .prepare('SELECT status, error_category FROM agent_runs WHERE id = ?')
        .get('run-two'),
    ).toEqual({ status: 'failed', error_category: 'cache_race_resolved' });
    expect(
      handle.client
        .prepare("SELECT count(*) FROM agent_runs WHERE cache_key = ? AND status = 'succeeded'")
        .pluck()
        .get('cache-key'),
    ).toBe(1);
  });

  it('stores redacted tool summaries without raw input or output', async () => {
    const { handle, store } = await setup();
    store.createRunning(running('run-tool'));
    store.saveToolCall({
      id: 'tool-one',
      agentRunId: 'run-tool',
      sequenceNo: 0,
      toolKey: 'profile.read',
      inputSummary: { profileIdPresent: true },
      outputSummary: { skillCount: 3 },
      status: 'succeeded',
      durationMs: 4,
      errorSummary: null,
    });
    const row = handle.client
      .prepare('SELECT sequence_no, payload_json FROM events WHERE id = ?')
      .get('tool-one');
    expect(row).toMatchObject({ sequence_no: 1 });
    expect(JSON.parse((row as { payload_json: string }).payload_json)).toMatchObject({
      inputSummary: { profileIdPresent: true },
      outputSummary: { skillCount: 3 },
    });
  });
});

function billing(id: string, overrides: Partial<ModelBilling> = {}): ModelBilling {
  return modelBillingSchema.parse({
    requestId: id,
    application: 'JobHunter',
    provider: 'gateway.test',
    model: 'unknown-model',
    requestedAt: Date.parse('2026-12-17T08:10:08.168Z'),
    inputTokens: 1000,
    outputTokens: 100,
    cacheReadTokens: 200,
    cacheWriteTokens: 0,
    uncachedInputTokens: 800,
    inputCostMicros: null,
    outputCostMicros: null,
    cacheReadCostMicros: null,
    cacheWriteCostMicros: null,
    totalCostMicros: null,
    currency: 'USD',
    pricingVersion: 'unpriced',
    period: 'unknown',
    precision: 'unpriced',
    rates: null,
    ...overrides,
  });
}

describe('model request pricing backfill', () => {
  it('backfills catalog prices once and refreshes run totals without changing snapshots', async () => {
    const { store, ledger, prices } = await setup();
    store.createRunning({
      ...running('catalog-run', 'catalog-run'),
      agentKey: 'repricing-fixture',
      pricingVersion: 'unpriced',
    });
    ledger.save('catalog-run', {
      id: 'catalog-target',
      state: 'completed',
      billing: billing('catalog-target', { model: 'DeepSeek-V4.1-Flash-1214' }),
    });
    ledger.save('catalog-run', {
      id: 'known-snapshot',
      state: 'completed',
      billing: billing('known-snapshot', {
        inputTokens: 10,
        outputTokens: 0,
        cacheReadTokens: 0,
        uncachedInputTokens: 10,
        inputCostMicros: 50,
        outputCostMicros: 0,
        cacheReadCostMicros: 0,
        cacheWriteCostMicros: 0,
        totalCostMicros: 50,
        pricingVersion: 'stored-snapshot',
        period: 'fixed',
        precision: 'reported',
      }),
    });
    ledger.save('catalog-run', {
      id: 'known-free',
      state: 'completed',
      billing: billing('known-free', {
        inputCostMicros: 0,
        outputCostMicros: 0,
        cacheReadCostMicros: 0,
        cacheWriteCostMicros: 0,
        totalCostMicros: 0,
        pricingVersion: 'free-zero',
        period: 'fixed',
        precision: 'reported',
      }),
    });
    ledger.save('catalog-run', {
      id: 'no-usage',
      state: 'completed',
      billing: billing('no-usage', {
        inputTokens: null,
        outputTokens: null,
        cacheReadTokens: null,
        cacheWriteTokens: null,
        uncachedInputTokens: null,
      }),
    });

    expect(backfillModelRequestPricing(ledger, prices)).toBe(1);
    expect(backfillModelRequestPricing(ledger, prices)).toBe(0);
    const calls = new Map(ledger.listForRun('catalog-run').map((call) => [call.requestId, call]));
    expect(calls.get('catalog-target')).toMatchObject({
      inputCostMicros: 240,
      outputCostMicros: 120,
      cacheReadCostMicros: 1,
      totalCostMicros: 361,
      precision: 'reported',
    });
    expect(calls.get('catalog-target')?.pricingVersion).toContain('gateway-reference-cc-switch');
    expect(calls.get('known-snapshot')).toMatchObject({
      totalCostMicros: 50,
      pricingVersion: 'stored-snapshot',
    });
    expect(calls.get('known-free')).toMatchObject({
      totalCostMicros: 0,
      pricingVersion: 'free-zero',
    });
    expect(calls.get('no-usage')).toMatchObject({
      totalCostMicros: null,
      precision: 'unpriced',
    });
    expect(store.get('catalog-run')).toMatchObject({
      estimatedCostMicros: 411,
    });
    expect(store.get('catalog-run')?.pricingVersion).not.toBe('unpriced');
  });

  it('uses a saved override for only the matching case-insensitive scope', async () => {
    const { store, ledger, prices } = await setup();
    store.createRunning({
      ...running('custom-run', 'custom-run'),
      agentKey: 'repricing-fixture',
      pricingVersion: 'unpriced',
    });
    store.createRunning({
      ...running('other-run', 'other-run'),
      agentKey: 'repricing-fixture',
      pricingVersion: 'unpriced',
    });
    ledger.save('custom-run', {
      id: 'custom-target',
      state: 'completed',
      billing: billing('custom-target', {
        model: 'Custom-Model',
        inputTokens: 100,
        outputTokens: 10,
        cacheReadTokens: 0,
        uncachedInputTokens: 100,
      }),
    });
    ledger.save('other-run', {
      id: 'other-target',
      state: 'completed',
      billing: billing('other-target', { provider: 'other.test', model: 'other-model' }),
    });
    prices.save({
      provider: 'gateway.test',
      model: 'custom-model',
      currency: 'USD',
      rates: { inputPrice: 2, outputPrice: 4, cacheReadPrice: 0, cacheWritePrice: 0 },
    });

    expect(
      backfillModelRequestPricing(ledger, prices, {
        provider: 'gateway.test',
        model: 'CUSTOM-MODEL',
        currency: 'USD',
      }),
    ).toBe(1);
    expect(ledger.listForRun('custom-run')[0]).toMatchObject({
      inputCostMicros: 200,
      outputCostMicros: 40,
      totalCostMicros: 240,
      precision: 'reported',
    });
    expect(store.get('custom-run')?.estimatedCostMicros).toBe(240);
    expect(ledger.listForRun('other-run')[0]).toMatchObject({
      totalCostMicros: null,
      precision: 'unpriced',
    });
    expect(store.get('other-run')?.estimatedCostMicros).toBeNull();
    expect(backfillModelRequestPricing(ledger, prices)).toBe(0);
  });
});
