import { calculateBilling } from './fixtures/calculate-model-billing.js';
import { UsageService } from '../src/usage/service.js';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { z } from 'zod';
import {
  AgentRunner,
  AgentRuntimeError,
  defineAgent,
  withModelMessage,
} from '../src/agent/index.js';
import { OpenAiCompatibleModelClient } from '../src/models/openai-client.js';
import { AnthropicModelClient } from '../src/models/anthropic-client.js';
import { SqliteAgentRunStore } from '../src/persistence/agent-run-store.js';
import { SqliteAgentRunCleanup } from '../src/persistence/agent-run-cleanup.js';
import { SqliteModelRequestRepository } from '../src/persistence/model-request-repository.js';
import { SqliteUsageRepository } from '../src/persistence/usage-repository.js';
import { openSqliteDatabase } from '../src/persistence/connection.js';

import { database } from './fixtures/database.js';
const agent = {
  key: 'ledger-fixture',
  outputSchemaVersion: '1',
  outputSchemaName: 'Result',
  systemPrompt: 'Return fixture JSON',
  inputSchema: z.object({}),
  outputSchema: z.object({ ok: z.boolean() }),
  toolIds: [],
  limits: {
    maxSteps: 2,
    timeoutMs: 10000,
    maxInputTokens: 1000,
    maxOutputTokens: 1000,
    maxEstimatedCostMicros: 10000,
  },
};
const definition = defineAgent(agent);
const endpoint = { baseUrl: 'https://fixture.test/v1', apiKey: 'synthetic', model: 'fixture' };
/** 协商和限流恢复共用截然可辨的第二次请求用量。 */
function successfulReply(value: object = { ok: true }): Response {
  return Response.json({
    choices: [{ message: { content: JSON.stringify(value) } }],
    usage: { prompt_tokens: 10, completion_tokens: 2 },
  });
}

it.each(['malformed', 'empty', 'refusal'] as const)(
  'keeps Anthropic %s diagnostics on the originating request',
  async (scenario) => {
    const db = await database();
    const runningRequestIds: string[] = [];
    const model = new AnthropicModelClient({
      baseUrl: 'https://fixture.test',
      apiKey: 'synthetic',
      model: 'fixture',
      fetchImplementation: () => {
        const id = db.client
          .prepare("SELECT id FROM model_requests WHERE state='running'")
          .pluck()
          .get();
        runningRequestIds.push(z.string().parse(id));
        const first = runningRequestIds.length === 1;
        const text = !first && scenario === 'malformed' ? '{"ok":true}' : 'private non-JSON answer';
        return Promise.resolve(
          Response.json({
            content: first && scenario === 'empty' ? [] : [{ type: 'text', text }],
            stop_reason: scenario === 'refusal' ? 'refusal' : 'end_turn',
            usage: { input_tokens: first ? 3 : 5, output_tokens: first ? 1 : 2 },
          }),
        );
      },
    });
    const store = new SqliteAgentRunStore(db.client);
    const runner = new AgentRunner({ model, store, createId: randomUUID });

    const execution = runner.run({ definition, value: {}, signal: new AbortController().signal });
    if (scenario === 'malformed')
      await expect(execution).resolves.toMatchObject({ output: { ok: true } });
    else
      await expect(execution).rejects.toMatchObject({
        category: scenario === 'refusal' ? 'content_rejected' : 'invalid_json',
      });

    const runId = z.string().parse(db.client.prepare('SELECT id FROM agent_runs').pluck().get());
    const calls = new SqliteModelRequestRepository(db.client).listForRun(runId);
    expect(calls).toHaveLength(scenario === 'refusal' ? 1 : 2);
    expect(calls.map((call) => call.requestId)).toEqual(runningRequestIds);
    expect(calls[0]).toMatchObject({
      statusCode: 200,
      inputTokens: 3,
      outputTokens: 1,
    });
    expect(calls[0]?.failureReason).toContain(
      scenario === 'refusal' ? 'rejected' : 'JSON 解析失败',
    );
    if (scenario !== 'refusal') {
      expect(calls[1]).toMatchObject({ statusCode: 200, inputTokens: 5, outputTokens: 2 });
      expect(calls[1]?.failureReason).toEqual(scenario === 'empty' ? 'JSON 解析失败' : undefined);
    }
    expect(JSON.stringify(calls)).not.toContain('private non-JSON answer');
  },
);

it.each([true, false])(
  'keeps long validation hints out of the ledger without blocking repair, valid=%s',
  async (validRepair) => {
    const db = await database();
    let calls = 0;
    const model = new OpenAiCompatibleModelClient({
      ...endpoint,
      fetchImplementation: () =>
        Promise.resolve(successfulReply({ valid: ++calls === 2 && validRepair })),
    });
    const store = new SqliteAgentRunStore(db.client);
    const runner = new AgentRunner({ store, model, createId: randomUUID });
    const customAgent = defineAgent({
      ...agent,
      key: 'long-diagnostic',
      outputSchema: z.object({ valid: z.boolean() }),
      validateOutput: (output) => {
        if (!output.valid)
          throw new AgentRuntimeError('invalid_output', 'safe validation issue '.repeat(30));
      },
    });
    const execute = runner.run({
      definition: customAgent,
      value: {},
      signal: new AbortController().signal,
    });
    if (validRepair) expect((await execute).run.status).toBe('succeeded');
    else await expect(execute).rejects.toMatchObject({ category: 'invalid_output' });
    expect(calls).toBe(2);
    const row = db.client.prepare('SELECT id FROM agent_runs').get() as { id: string };
    const requests = new SqliteModelRequestRepository(db.client).listForRun(row.id);
    expect(requests).toHaveLength(2);
    expect(requests[0]?.failureReason).toBe('输出校验未通过');
    expect(store.get(row.id)?.errorSummary).toBe(validRepair ? null : '输出校验未通过');
    expect(store.get(row.id)?.errorCategory).toBe(validRepair ? null : 'invalid_output');
  },
);

it.each([true, false])(
  'keeps both real HTTP calls in one run during output repair, valid=%s',
  async (validRepair) => {
    const db = await database();
    let sent = 0;
    const model = new OpenAiCompatibleModelClient({
      ...endpoint,
      fetchImplementation: (_url, init) => {
        sent++;
        if (sent === 2) {
          const request = JSON.parse(z.string().parse(init?.body)) as {
            messages: { content: string }[];
          };
          const content = JSON.parse(request.messages[1]?.content ?? '{}') as {
            repair: { validationSummary: string };
          };
          expect(content.repair.validationSummary).toContain('match: unrecognized_keys');
          expect(content.repair.validationSummary).toContain(
            'remove unexpected fields [dimensions]',
          );
          expect(content.repair.validationSummary).not.toContain('sensitive fixture value');
          expect(
            db.client
              .prepare("SELECT count(*) FROM model_requests WHERE state='completed'")
              .pluck()
              .get(),
          ).toBe(1);
        }
        const invalid = sent === 1 || !validRepair;
        const match = {
          score: 80,
          reasons: ['Synthetic evidence'],
          ...(invalid ? { dimensions: ['sensitive fixture value'] } : {}),
        };
        return Promise.resolve(successfulReply({ match }));
      },
    });
    const store = new SqliteAgentRunStore(db.client);
    const runner = new AgentRunner({ store, model, createId: randomUUID });
    const customAgent = defineAgent({
      ...agent,
      key: 'output-repair-fixture',
      outputSchema: z
        .object({
          match: z
            .object({ score: z.number().int().min(0).max(100), reasons: z.array(z.string()) })
            .strict(),
        })
        .strict(),
    });
    const input = {
      definition: customAgent,
      value: {},
      signal: new AbortController().signal,
      execution: { taskId: 'repair-task', stepKey: 'analysis', resourceKey: 'job' },
    };
    if (validRepair) {
      const result = await runner.runStep(input);
      expect(result.run.status).toBe('succeeded');
      expect((await runner.runStep(input)).run.id).toBe(result.run.id);
    } else {
      await expect(runner.runStep(input)).rejects.toMatchObject({ category: 'schema_mismatch' });
    }
    const rows = db.client.prepare('SELECT id FROM agent_runs').all() as { id: string }[];
    expect(rows).toHaveLength(1);
    expect(sent).toBe(2);
    const record = store.get(rows[0]?.id ?? 'missing');
    expect(record?.requestIds).toHaveLength(2);
    expect(new Set(record?.requestIds).size).toBe(2);
    expect(record?.billingCalls?.map((call) => call.statusCode)).toEqual([200, 200]);
    expect(record?.billingCalls?.[0]?.failureReason).toBe('输出结构不符');
    expect(record?.billingCalls?.[1]?.failureReason).toBe(validRepair ? undefined : '输出结构不符');
    expect(record?.errorSummary).toBe(validRepair ? null : '输出结构不符');
    // 重复记账不含诊断时也不能清除已保存的失败原因。
    const first = record?.billingCalls?.[0];
    if (!first?.requestId) throw new Error('Missing first request');
    const { failureReason: _reason, ...billingOnly } = first;
    void _reason;
    const ledger = new SqliteModelRequestRepository(db.client);
    ledger.save(rows[0]?.id ?? 'missing', {
      id: first.requestId,
      state: 'completed',
      billing: billingOnly,
    });
    expect(ledger.listForRun(rows[0]?.id ?? 'missing')[0]?.failureReason).toBe('输出结构不符');
    expect(
      new SqliteUsageRepository(db.client)
        .page({ start: 0, end: Date.now() + 1000 }, 0, 20)
        .find((call) => call.id === first.requestId)?.failureReason,
    ).toBe('输出结构不符');
    expect(
      db.client
        .prepare("SELECT count(*) FROM events WHERE stream_type='model_request'")
        .pluck()
        .get(),
    ).toBe(validRepair ? 1 : 2);
    expect(record).toMatchObject({ inputTokens: 20, outputTokens: 4 });
    expect(
      db.client
        .prepare("SELECT count(*) FROM model_requests WHERE state='completed'")
        .pluck()
        .get(),
    ).toBe(2);
    expect(record?.errorSummary ?? '').not.toContain('sensitive fixture value');
  },
);

/** 工具执行时检查已完成请求可见，避免仅运行结束后落库的实现误通过。 */
it('persists each negotiation attempt before the next HTTP and retains the ledger after run cleanup (USG-009, USG-010)', async () => {
  const db = await database();
  let sent = 0;
  const now = Date.parse('2026-11-04T12:00:00Z');
  const model = new OpenAiCompatibleModelClient({
    ...endpoint,
    now: () => now,
    fetchImplementation: () => {
      sent++;
      const records = db.client
        .prepare('SELECT id, state, status_code FROM model_requests ORDER BY rowid')
        .all();
      if (sent === 1) expect(records).toMatchObject([{ state: 'running', status_code: null }]);
      else {
        expect(records).toMatchObject([
          { state: 'completed', status_code: 400 },
          { state: 'running', status_code: null },
        ]);
        expect(db.client.prepare('SELECT status FROM agent_runs').pluck().get()).toBe('running');
      }
      return Promise.resolve(
        sent === 1
          ? new Response('unsupported response_format', { status: 400 })
          : successfulReply(),
      );
    },
  });
  const store = new SqliteAgentRunStore(db.client);
  const runner = new AgentRunner({ store, model, createId: randomUUID, now: () => now });

  const input = {
    definition,
    value: {},
    signal: new AbortController().signal,
    execution: { taskId: 'ledger-task', stepKey: 'test', resourceKey: 'one' },
  };
  db.client.exec(
    "INSERT INTO ai_sessions(id,prompt_id,title,created_at,updated_at) VALUES('conversation','3304c54d-a586-4e93-a6d5-f9051822c5c7','合成对话',1,1); INSERT INTO ai_messages VALUES('reply','conversation','assistant','',1,'pending',1,1);",
  );
  const result = await withModelMessage('reply', () => runner.runStep(input));
  expect(result.run.requestIds).toHaveLength(2);
  expect(db.client.prepare('SELECT ai_message_id FROM model_requests').pluck().all()).toEqual([
    'reply',
    'reply',
  ]);
  db.client.prepare("DELETE FROM ai_sessions WHERE id='conversation'").run();
  expect(db.client.prepare('SELECT ai_message_id FROM model_requests').pluck().all()).toEqual([
    null,
    null,
  ]);
  expect(new Set(result.run.requestIds).size).toBe(2);
  expect(result.run.billingCalls?.map((call) => call.statusCode)).toEqual([400, 200]);
  expect(result.run.billingCalls?.[0]?.failureReason).toContain('HTTP 400');
  expect(result.run.billingCalls?.[0]?.inputTokens).toBeNull();
  expect(result.run.billingCalls?.[1]).toMatchObject({
    firstTokenMs: null,
    outputTokensPerSecond: null,
  });
  expect(result.run.billingCalls?.[1]?.failureReason).toBeUndefined();
  const ledger = new SqliteModelRequestRepository(db.client);
  const call = ledger.listForRun(result.run.id)[1];
  if (!call?.requestId) throw new Error('Missing request ID');
  ledger.save(result.run.id, { id: call.requestId, state: 'completed', billing: call });
  await runner.runStep(input);
  expect(sent).toBe(2);
  const usage = new SqliteUsageRepository(db.client);
  const before = usage.page({ start: 0, end: now + 1 }, 0, 20);
  expect(before).toHaveLength(2);
  new SqliteAgentRunCleanup(db.client).prune(result.run.id, false);
  expect(store.get(result.run.id)).toBeNull();
  expect(db.client.prepare('SELECT agent_run_id FROM model_requests').all()).toEqual([
    { agent_run_id: null },
    { agent_run_id: null },
  ]);
  expect(usage.page({ start: 0, end: now + 1 }, 0, 20)).toEqual(
    before.map((call) => ({ ...call, status: 'deleted' })),
  );
  expect(db.client.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  const plan = db.client
    .prepare(
      'EXPLAIN QUERY PLAN SELECT id FROM model_requests WHERE requested_at >= ? AND requested_at < ?',
    )
    .all(0, now + 1);
  expect(JSON.stringify(plan)).toContain('model_requests_time_idx');
});

it('persists zero run cost for a failed request while keeping its per-call cost unknown (AGT-015)', async () => {
  const db = await database();
  // 1、网关连接被拒：请求未送达且没有上报用量，运行成本按 0 入账。
  const model = new OpenAiCompatibleModelClient({
    ...endpoint,
    fetchImplementation: () =>
      Promise.reject(
        Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), { code: 'ECONNREFUSED' }),
      ),
  });
  const store = new SqliteAgentRunStore(db.client);
  const runner = new AgentRunner({ store, model, createId: randomUUID });

  await expect(
    runner.run({ definition, value: {}, signal: new AbortController().signal }),
  ).rejects.toMatchObject({ category: 'temporary' });
  const persisted = db.client
    .prepare(
      'SELECT status, input_tokens, output_tokens, estimated_cost_micros, pricing_version FROM agent_runs',
    )
    .get();
  expect(persisted).toEqual({
    status: 'failed',
    input_tokens: 0,
    output_tokens: 0,
    estimated_cost_micros: 0,
    pricing_version: 'unpriced',
  });
  // 2、逐请求明细仍保持未知
  expect(
    db.client.prepare('SELECT total_cost_micros, pricing_version FROM model_requests').all(),
  ).toEqual([{ total_cost_micros: null, pricing_version: 'unpriced' }]);
});

it('persists failed HTTP attempts, retries once and filters HTTP status independently of the final run (USG-006)', async () => {
  const db = await database();
  let calls = 0;
  const now = Date.parse('2026-11-04T12:00:00Z');
  const client = new OpenAiCompatibleModelClient({
    baseUrl: 'https://api.example.test',
    apiKey: 'synthetic-secret',
    model: 'fixture',
    now: () => now,
    fetchImplementation: () =>
      Promise.resolve(
        ++calls === 1 ? new Response('rate limited', { status: 429 }) : successfulReply(),
      ),
  });
  const store = new SqliteAgentRunStore(db.client);
  const runner = new AgentRunner({ store, model: client, now: () => now, createId: randomUUID });

  const input = {
    definition,
    value: {},
    signal: new AbortController().signal,
    execution: { taskId: 'synthetic-task', stepKey: 'test', resourceKey: 'one' },
  };
  await expect(runner.runStep(input)).rejects.toMatchObject({ category: 'rate_limited' });
  const service = new UsageService(new SqliteUsageRepository(db.client));
  expect(service.query({}, now).calls[0]).toMatchObject({
    statusCode: 429,
    status: 'failed',
    provider: 'api.example.test',
    application: 'JobHunter',
  });
  const success = await runner.runStep(input);
  expect(success.run.billingCalls?.map((call) => call.statusCode)).toEqual([429, 200]);
  expect(success.run.inputTokens).toBe(10);
  expect(service.query({ statusCode: '429' }, now)).toMatchObject({
    total: { requests: 1 },
    calls: [{ statusCode: 429, status: 'succeeded' }],
  });
  expect(
    service.query({ provider: 'api.example.test', statusCode: '200' }, now).total.requests,
  ).toBe(1);
  expect(service.query({ statusCode: 'unknown' }, now).total.requests).toBe(0);
  await runner.runStep(input);
  expect(calls).toBe(2);
  expect(service.query({}, now).total.requests).toBe(2);
  expect(JSON.stringify(service.query({}, now))).not.toContain('synthetic-secret');
});

it('retains an interrupted request start without inventing final usage (USG-009)', async () => {
  const db = await database();
  db.client.exec(
    `INSERT INTO agent_runs (id,agent_key,definition_hash,model_config_hash,input_hash,cache_key,status,started_at) VALUES ('run','fixture','definition','m','i','c','running',1)`,
  );
  const ledger = new SqliteModelRequestRepository(db.client);
  const billing = calculateBilling({
    model: 'fixture',
    baseUrl: 'https://fixture.test',
    requestedAt: 1,
    currency: 'USD',
    inputTokens: null,
    outputTokens: null,
    cacheWriteTokens: null,
    cacheReadTokens: null,
    uncachedInputTokens: null,
  });
  ledger.save('run', { id: 'request', state: 'running', billing });
  db.close();
  const reopened = openSqliteDatabase({ dataRoot: db.dataRoot });
  try {
    expect(
      new SqliteUsageRepository(reopened.client).page({ start: 0, end: 2 }, 0, 20),
    ).toMatchObject([
      {
        id: 'request',
        requestState: 'running',
        statusCode: null,
        inputTokens: null,
        totalCostMicros: null,
        durationMs: null,
      },
    ]);
  } finally {
    reopened.close();
  }
});
