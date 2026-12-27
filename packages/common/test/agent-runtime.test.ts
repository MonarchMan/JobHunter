import { MemoryAgentRunStore } from '../../../scripts/test/agent-run-store.js';
import { assertExamples } from '../../../scripts/test/examples.js';
import { FakeModelClient } from '../src/models/fake-model-client.js';
import { createSafeLogger, withLogContext } from '../src/logging/index.js';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  AgentRunner,
  agentDefinitionHash,
  canonicalJson,
  hashCanonical,
  AgentRuntimeError,
  ModelClientError,
  ModelRequestPersistenceError,
  PromptRegistry,
  SkillRegistry,
  skillToolId,
  ToolRegistry,
  assertPromptMatchesDefinition,
  defineAgent,
  evaluateAssertions,
  runEvaluation,
  sanitizeAgentErrorSummary,
  type AgentDefinition,
  type ModelClient,
  type ModelResponse,
} from '../src/agent/index.js';

const usage = { inputTokens: 3, outputTokens: 2, estimatedCostMicros: 4 };
const output = (answer: unknown): ModelResponse => ({
  kind: 'output',
  output: { answer },
  usage,
});

/** 构造供应商未能按 JSON 契约返回的终止正文。 */
const unparsed = (text: string): ModelResponse => ({ kind: 'unparsed_output', text, usage });

/** 构造测试输入或执行断言的辅助逻辑。 */
function definition(
  overrides: Partial<AgentDefinition<{ text: string }, { answer: string }>> = {},
): AgentDefinition<{ text: string }, { answer: string }> {
  return defineAgent({
    key: 'test-agent',
    outputSchemaVersion: 'schema-v1',
    outputSchemaName: 'TestOutput',
    systemPrompt: 'Return a structured answer using only the supplied input.',
    inputSchema: z.object({ text: z.string() }).strict(),
    outputSchema: z.object({ answer: z.string() }).strict(),
    toolIds: [],
    limits: {
      timeoutMs: 1_000,
      maxSteps: 3,
      maxInputTokens: 1_000,
      maxOutputTokens: 100,
      maxEstimatedCostMicros: 100,
    },
    ...overrides,
  });
}

let nextId = 0;

/** 构造测试输入或执行断言的辅助逻辑。 */
function runner(store: MemoryAgentRunStore, model: ModelClient, tools?: ToolRegistry): AgentRunner {
  let now = 1_000;
  return new AgentRunner({
    store,
    model,
    ...(tools ? { tools } : {}),
    createId: () => `id-${String(++nextId)}`,
    now: () => ++now,
  });
}

const execution = { taskId: 'task-1', stepKey: 'test', resourceKey: 'one' };
/** 普通调用和可恢复任务共享请求内容，只有后者显式传入执行标识。 */
function sampleRequest(text: string): {
  definition: ReturnType<typeof definition>;
  value: { text: string };
  signal: AbortSignal;
} {
  return { definition: definition(), value: { text }, signal: new AbortController().signal };
}

const tool = {
  key: 'lookup',
  description: 'Read one fixture.',
  readOnly: true as const,
  inputSchema: z.object({ id: z.string() }),
  outputSchema: z.object({ detail: z.string() }),
  summarizeInput: () => ({ fields: ['id'] }),
  summarizeOutput: () => ({ fields: ['detail'] }),
  execute: () => Promise.resolve({ detail: 'sensitive output' }),
};

describe('agent runtime', () => {
  it('loads only an authorized skill on demand and isolates recovery by its contents', async () => {
    const id = 'interview';
    const key = skillToolId(id);
    const call: ModelResponse = {
      kind: 'tool_calls',
      calls: [{ id: 'load', toolKey: key, input: {} }],
      usage,
    };
    const model = new FakeModelClient([call, call, output('done'), output('updated')]);
    const store = new MemoryAgentRunStore();
    const request = {
      definition: definition({ toolIds: [key] }),
      value: { text: 'interview' },
      signal: new AbortController().signal,
      execution: { taskId: 'interview', stepKey: 'prepare', resourceKey: 'project' },
    };
    const authorized = { ...request, authorizedToolIds: [key] };
    const host = (file: URL): AgentRunner => {
      const tools = new ToolRegistry();
      new SkillRegistry(tools).register({ id, description: '模拟面试追问', file });
      return runner(store, model, tools);
    };
    const runtime = host(new URL('./fixtures/interview-skill/SKILL.md', import.meta.url));
    await expect(runtime.runStep(request)).rejects.toMatchObject({ category: 'tool_error' });
    expect(model.requests[0]?.tools).toEqual([]);
    await runtime.runStep(authorized);
    expect(model.requests[2]?.toolRounds?.[0]?.results[0]?.output).toContain('具体决策');
    expect(JSON.stringify(store.toolCalls)).not.toContain('具体决策');
    expect((await runtime.runStep(authorized)).cacheHit).toBe(true);
    const updated = host(new URL('./fixtures/interview-skill/revised.md', import.meta.url));
    expect((await updated.runStep(authorized)).output).toEqual({ answer: 'updated' });
    expect(model.requests).toHaveLength(4);
  });

  it('retains execution failure when persisting the final failed state also fails', async () => {
    const store = new MemoryAgentRunStore();
    const original = new ModelClientError('temporary', 'synthetic model failure', true);
    const persistenceError = new Error('synthetic run audit failure');
    store.completeFailed = () => {
      throw persistenceError;
    };
    await expect(
      runner(store, new FakeModelClient([original])).run(sampleRequest('fixture')),
    ).rejects.toMatchObject({
      category: 'temporary',
      cause: expect.objectContaining({ errors: [original, persistenceError] }) as unknown,
    });
  });
  assertExamples([false, true])(
    'preserves tool failures even when failure recording also fails (%s)',
    async (recordFails) => {
      const store = new MemoryAgentRunStore();
      const original = new Error('synthetic tool failure');
      const persistenceError = new Error('synthetic tool audit failure');
      if (recordFails)
        store.saveToolCall = () => {
          throw persistenceError;
        };
      const model = new FakeModelClient([
        { kind: 'tool_calls', calls: [{ id: 'call-1', toolKey: 'lookup', input: {} }], usage },
      ]);
      const failing = {
        ...tool,
        inputSchema: z.object({}),
        execute: () => Promise.reject(original),
      };
      await expect(
        runner(store, model, new ToolRegistry([failing])).run({
          definition: definition({ toolIds: [tool.key] }),
          authorizedToolIds: [tool.key],
          value: { text: 'fixture' },
          signal: new AbortController().signal,
        }),
      ).rejects.toMatchObject({
        category: 'tool_error',
        cause: recordFails
          ? (expect.objectContaining({ errors: [original, persistenceError] }) as unknown)
          : original,
      });
    },
  );
  it('restarts a step whose recovery body was cleared without colliding with its old success', async () => {
    const store = new MemoryAgentRunStore();
    const model = new FakeModelClient([output('first'), output('fresh')]);
    const runtime = runner(store, model);
    const request = { ...sampleRequest('same'), execution };
    const first = await runtime.runStep(request);
    store.runs.set(first.run.id, { ...first.run, output: null });
    const result = await runtime.runStep(request);
    expect(result.output.answer).toBe('fresh');
    expect(result.run.id).toBe(first.run.id);
    expect(model.requests).toHaveLength(2);
  });

  it('isolates recovery by task, step, resource and input', async () => {
    const store = new MemoryAgentRunStore();
    const model = new FakeModelClient(
      ['first', 'task', 'step', 'resource', 'input', 'prompt'].map(output),
    );
    const runtime = runner(store, model);
    const request = { ...sampleRequest('same'), execution };
    const first = await runtime.runStep(request);
    const replay = await runtime.runStep(request);
    expect(first.cacheHit).toBe(false);
    expect(replay.cacheHit).toBe(true);
    expect(replay.run.id).toBe(first.run.id);
    expect(replay.output.answer).toBe('first');
    expect(model.requests).toHaveLength(1);
    for (const execution of [
      { ...request.execution, taskId: 'task-2' },
      { ...request.execution, stepKey: 'step-2' },
      { ...request.execution, resourceKey: 'resource-2' },
    ]) {
      const result = await runtime.runStep({ ...request, execution });
      expect(result.run.id).not.toBe(first.run.id);
      expect(result.run.execution).toEqual(execution);
    }
    expect((await runtime.runStep({ ...request, value: { text: 'changed' } })).run.id).not.toBe(
      first.run.id,
    );
    const next = await runtime.runStep({
      ...request,
      definition: definition({ systemPrompt: 'Changed prompt content.' }),
    });
    expect(next.run.cacheKey).not.toBe(first.run.cacheKey);
    expect(model.requests).toHaveLength(6);
    expect(store.runs.size).toBe(6);
  });

  it('reuses the failed ID and accumulates billable failed attempts', async () => {
    const store = new MemoryAgentRunStore();
    const runtime = runner(store, new FakeModelClient([output(42), output(42), output('ok')]));
    const request = { ...sampleRequest('retry-priced'), execution };
    await expect(runtime.runStep(request)).rejects.toMatchObject({ category: 'invalid_output' });
    const failed = [...store.runs.values()][0];
    const succeeded = await runtime.runStep(request);
    expect(succeeded.run.id).toBe(failed?.id);
    expect(store.runs.size).toBe(1);
    expect(succeeded.run.inputTokens).toBe(9);
    expect(succeeded.run.estimatedCostMicros).toBe(12);
    expect(succeeded.run.errorSummary).toBeNull();
  });

  it('never recovers ordinary calls and stores only their output hashes', async () => {
    const store = new MemoryAgentRunStore();
    const runtime = runner(
      store,
      new FakeModelClient([output(42), output(42), output('ok'), output('new')]),
    );
    const request = {
      definition: definition(),
      value: { text: 'private-resume-body@example.com' },
      signal: new AbortController().signal,
    };
    await expect(runtime.run(request)).rejects.toThrow();
    const failedId = [...store.runs.keys()][0];
    const first = await runtime.run(request);
    const second = await runtime.run(request);
    expect(first.run.id).not.toBe(failedId);
    expect(first.output.answer).toBe('ok');
    expect(second.output.answer).toBe('new');
    for (const call of [first, second]) {
      expect(call.cacheHit).toBe(false);
      expect(call.run.outputHash).toMatch(/^[a-f0-9]{64}$/u);
    }
    const persisted = JSON.stringify([...store.runs.values()]);
    expect(persisted).not.toContain('private-resume-body@example.com');
    expect(persisted).not.toContain('supplied input');
    expect(store.runs.size).toBe(3);
    expect([...store.runs.values()].every((record) => record.output === null)).toBe(true);
  });
  const base = {
    model: 'deepseek-flash',
    requestedAt: Date.parse('2026-10-30T03:59:59Z'),
    inputTokens: 3,
    outputTokens: 2,
    cacheReadTokens: null,
    cacheWriteTokens: null,
    uncachedInputTokens: null,
    inputCostMicros: 1,
    outputCostMicros: 2,
    cacheReadCostMicros: 0,
    cacheWriteCostMicros: 0,
    totalCostMicros: 3,
    currency: 'USD' as const,
    pricingVersion: 'peak',
    period: 'peak' as const,
    precision: 'cache-miss-assumed' as const,
    rates: null,
  };
  it('links rejected output to its completed request without exposing the response', async () => {
    const lines: string[] = [];
    const logger = createSafeLogger({ stderr: { write: (line) => lines.push(line) } });
    const runtime = runner(
      new MemoryAgentRunStore(),
      new FakeModelClient([
        {
          ...unparsed('private-body'),
          usage: { ...usage, billing: { ...base, requestId: 'rejected' } },
        },
        output('ok'),
      ]),
    );
    await withLogContext({}, () => runtime.run(sampleRequest('test')), logger);
    await logger.close();
    const rejected = lines.find((line) => line.includes('model.output.rejected'));
    expect(rejected).toContain('"modelRequestId":"rejected"');
    expect(lines.join('')).not.toContain('private-body');
  });
  it('keeps ledger failure terminal when the Agent timeout fires first', async () => {
    const model = new FakeModelClient([
      (_request, signal) =>
        new Promise<ModelResponse>((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => {
              reject(new ModelRequestPersistenceError('req', 'completed'));
            },
            { once: true },
          );
        }),
    ]);
    await expect(
      runner(new MemoryAgentRunStore(), model).run({
        definition: definition({ limits: { ...definition().limits, timeoutMs: 10 } }),
        value: { text: 'test' },
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ category: 'storage', retryable: false, requestId: 'req' });
    expect(model.requests).toHaveLength(1);
  });
  it('logs negotiation and terminal requests at default verbosity with ledger IDs', async () => {
    const lines: string[] = [];
    const logger = createSafeLogger({ stderr: { write: (line) => lines.push(line) } });
    const failure = new ModelClientError('temporary', 'unavailable', true);
    failure.usage = { ...usage, billingCalls: [{ ...base, requestId: 'failed' }] };
    const runtime = runner(
      new MemoryAgentRunStore(),
      new FakeModelClient([
        {
          ...output('ok'),
          usage: {
            ...usage,
            billingCalls: [
              { ...base, requestId: 'retry', statusCode: 400 },
              { ...base, requestId: 'ok', statusCode: 200 },
            ],
          },
        },
        failure,
      ]),
    );
    const call = (): Promise<unknown> =>
      withLogContext({}, () => runtime.run(sampleRequest('private-input')), logger);
    await call();
    await expect(call()).rejects.toBe(failure);
    await logger.close();
    const rows = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((row) => row.modelRequestId);
    expect(rows.map((row) => [row.event, row.modelRequestId, row.level])).toEqual([
      ['model.request.retry', 'retry', 40],
      ['model.request.completed', 'ok', 30],
      ['model.request.failed', 'failed', 50],
    ]);
    expect(lines.join('')).not.toContain('private-input');
  });
  it.each(['transport', 'validation'])(
    'preserves %s alongside a failed ledger update',
    async (phase) => {
      const store = new MemoryAgentRunStore();
      const storage = new Error('write failed');
      let writes = 0;
      store.saveModelRequest = () => {
        if (++writes === (phase === 'transport' ? 1 : 2)) throw storage;
      };
      const transport = new ModelClientError('temporary', 'connection lost', true);
      transport.usage = { ...usage, billing: { ...base, requestId: 'req' } };
      const model = new FakeModelClient([
        phase === 'transport' ? transport : { ...output(42), usage: transport.usage },
      ]);
      const failure: unknown = await runner(store, model)
        .run(sampleRequest('test'))
        .catch((error: unknown) => error);
      expect(failure).toMatchObject({
        category: 'storage',
        retryable: false,
        requestId: 'req',
        phase: 'completed',
      });
      if (!(failure instanceof Error && failure.cause instanceof AggregateError))
        throw new Error('Missing causes');
      expect(failure.cause.errors[0]).toMatchObject({
        category: phase === 'transport' ? 'temporary' : 'invalid_output',
      });
      expect(failure.cause.errors[1]).toBe(storage);
      expect(model.requests).toHaveLength(1);
    },
  );
  it('sums independently priced calls across a repair without losing unknown cache counts', async () => {
    const store = new MemoryAgentRunStore();
    const second = {
      ...base,
      requestedAt: Date.parse('2026-10-30T04:00:01Z'),
      totalCostMicros: 2,
      outputCostMicros: 1,
      pricingVersion: 'off-peak',
      period: 'off-peak' as const,
    };
    const model = new FakeModelClient([
      {
        kind: 'unparsed_output',
        text: 'invalid JSON',
        usage: { ...usage, estimatedCostMicros: 3, billing: base },
      },
      {
        kind: 'output',
        output: { answer: 'ok' },
        usage: { ...usage, estimatedCostMicros: 2, billing: second },
      },
    ]);
    const result = await runner(store, model).run(sampleRequest('test'));
    expect(result.run.estimatedCostMicros).toBe(5);
    expect(result.run.billingCalls).toMatchObject([base, second]);
    expect(result.run.pricingVersion).toBe('peak,off-peak');
  });
  it('repairs business validation before caching and rejects bad cached output', async () => {
    const store = new MemoryAgentRunStore();
    const model = new FakeModelClient([output('bad'), output('valid'), output('valid')]);
    const runtime = runner(store, model);
    const checked = definition({
      validateOutput: (value) => {
        if (value.answer !== 'valid')
          throw new AgentRuntimeError('invalid_output', 'Unknown reference ID ref-99.');
      },
    });
    const request = {
      definition: checked,
      value: { text: 'test' },
      signal: new AbortController().signal,
      execution: { taskId: 'task-1', stepKey: 'test', resourceKey: 'one' },
    };
    const first = await runtime.runStep(request);
    expect(first.output.answer).toBe('valid');
    expect(model.requests).toHaveLength(2);
    expect(model.requests[1]?.repair?.validationSummary).toContain('ref-99');
    expect((await runtime.runStep(request)).cacheHit).toBe(true);
    // 1、模拟历史坏缓存，确认失效保留审计并重新生成。
    store.runs.set(first.run.id, { ...first.run, output: { answer: 'bad' } });
    expect((await runtime.runStep(request)).cacheHit).toBe(false);
    expect(store.get(first.run.id)?.status).toBe('succeeded');
    expect(store.runs.size).toBe(1);
    expect(model.requests).toHaveLength(3);
  });

  it('shares one repair budget between schema and business failures', async () => {
    const store = new MemoryAgentRunStore();
    const model = new FakeModelClient([output(42), output('bad')]);
    const runtime = runner(store, model);
    await expect(
      runtime.run({
        definition: definition({
          validateOutput: () => {
            throw new AgentRuntimeError('invalid_output', 'Unknown reference ID ref-99.');
          },
        }),
        value: { text: 'test' },
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ category: 'invalid_output' });
    expect(model.requests).toHaveLength(2);
    expect([...store.runs.values()].map((run) => run.status)).toEqual(['failed']);
  });
  it('isolates schemas and execution limits by content without a version bump', () => {
    expect(canonicalJson({ b: 2, a: { y: 1, x: 0 } })).toBe('{"a":{"x":0,"y":1},"b":2}');
    expect(hashCanonical({ b: 2, a: 1 })).toBe(hashCanonical({ a: 1, b: 2 }));
    const original = agentDefinitionHash(definition());
    for (const change of [
      { outputSchema: z.object({ answer: z.string().min(5) }).strict() },
      { inputSchema: z.object({ text: z.string().min(5) }).strict() },
      { limits: { ...definition().limits, maxSteps: 4 } },
    ])
      expect(agentDefinitionHash(definition(change))).not.toBe(original);
  });

  it('retains a failed run and permits the same cache key to succeed later', async () => {
    const store = new MemoryAgentRunStore();
    const failedModel = new FakeModelClient([
      new ModelClientError('rate_limited', 'Rate limited.', true),
    ]);
    await expect(
      runner(store, failedModel).runStep({ ...sampleRequest('retry'), execution }),
    ).rejects.toMatchObject({ category: 'rate_limited', retryable: true });

    const success = await runner(store, new FakeModelClient([output('ok')])).runStep({
      ...sampleRequest('retry'),
      execution,
    });
    expect(success.output.answer).toBe('ok');
    expect([...store.runs.values()].map((run) => run.status)).toEqual(['succeeded']);
  });

  it.each(['schema', 'json'])('repairs malformed %s once without tools', async (kind) => {
    const model = new FakeModelClient([
      kind === 'schema' ? output(42) : unparsed('not json'),
      output('repaired'),
    ]);
    const result = await runner(new MemoryAgentRunStore(), model).run(sampleRequest('repair'));
    expect(result.output.answer).toBe('repaired');
    expect(model.requests).toHaveLength(2);
    expect(model.requests[1]?.tools).toEqual([]);
    expect(model.requests[1]?.repair).toBeDefined();
    if (kind === 'json')
      expect(model.requests[1]?.repair).toEqual({
        invalidOutput: 'not json',
        validationSummary: '<root>: invalid_json',
      });
  });

  it('fails after one repair when the repaired response is still not JSON', async () => {
    const store = new MemoryAgentRunStore();
    const model = new FakeModelClient([unparsed('first invalid'), unparsed('second invalid')]);

    await expect(runner(store, model).run(sampleRequest('bounded repair'))).rejects.toMatchObject({
      category: 'invalid_output',
    });
    expect(model.requests).toHaveLength(2);
  });

  it('rejects a tool that is not in the definition whitelist', async () => {
    const store = new MemoryAgentRunStore();
    const model = new FakeModelClient([
      {
        kind: 'tool_calls',
        calls: [{ id: 'call-1', toolKey: 'shell', input: {} }],
        usage,
      },
    ]);
    await expect(runner(store, model).run(sampleRequest('tool'))).rejects.toMatchObject({
      category: 'tool_error',
    });
    expect(store.toolCalls).toHaveLength(0);
  });

  it('repairs with tool evidence under per-response output limits and records only redacted summaries', async () => {
    const store = new MemoryAgentRunStore();
    const model = new FakeModelClient([
      {
        kind: 'tool_calls',
        calls: [{ id: 'call-1', toolKey: 'lookup', input: { id: 'secret-id' } }],
        text: 'Look up the evidence.',
        usage,
      },
      output(42),
      output('done'),
    ]);
    await runner(store, model, new ToolRegistry([tool])).run({
      definition: definition({
        toolIds: [tool.key],
        limits: { ...definition().limits, maxOutputTokens: usage.outputTokens },
      }),
      authorizedToolIds: [tool.key],
      value: { text: 'tool' },
      signal: new AbortController().signal,
    });
    expect(store.toolCalls).toHaveLength(1);
    const evidence = [
      {
        text: 'Look up the evidence.',
        results: [
          {
            callId: 'call-1',
            toolKey: 'lookup',
            input: { id: 'secret-id' },
            output: { detail: 'sensitive output' },
          },
        ],
      },
    ];
    expect(model.requests[0]?.toolRounds).toEqual([]);
    expect(model.requests[1]?.toolRounds).toEqual(evidence);
    expect(model.requests[2]?.repair?.evidence).toEqual(evidence);
    expect(model.requests[2]?.tools).toEqual([]);
    expect(JSON.stringify(store.toolCalls)).not.toContain('secret-id');
    expect(JSON.stringify(store.toolCalls)).not.toContain('sensitive output');
  });

  it('isolates both tool visibility and step recovery by call authorization', async () => {
    const tools = new ToolRegistry();
    tools.register(tool);
    tools.register({ ...tool, key: 'other' });
    const model = new FakeModelClient([
      output('authorized'),
      {
        kind: 'tool_calls',
        calls: [{ id: 'call-1', toolKey: 'lookup', input: { id: 'x' } }],
        usage,
      },
    ]);
    const store = new MemoryAgentRunStore();
    const runtime = runner(store, model, tools);
    const request = {
      definition: definition({ toolIds: ['lookup'] }),
      value: { text: 'same' },
      signal: new AbortController().signal,
      execution: { taskId: 'task-1', stepKey: 'step-1', resourceKey: 'resource-1' },
    };
    await runtime.runStep({ ...request, authorizedToolIds: ['lookup', 'other'] });
    await expect(runtime.runStep(request)).rejects.toMatchObject({ category: 'tool_error' });
    expect(model.requests[0]?.tools.map((entry) => entry.key)).toEqual(['lookup']);
    expect(model.requests[1]?.tools).toEqual([]);
    expect(store.toolCalls).toHaveLength(0);
  });

  it('terminates repeated tool calls at the step budget', async () => {
    const call: ModelResponse = {
      kind: 'tool_calls',
      calls: [{ id: 'call', toolKey: 'lookup', input: { id: 'x' } }],
      usage,
    };

    await expect(
      runner(
        new MemoryAgentRunStore(),
        new FakeModelClient([call, call]),
        new ToolRegistry([tool]),
      ).run({
        definition: definition({
          toolIds: [tool.key],
          limits: { ...definition().limits, maxSteps: 2 },
        }),
        authorizedToolIds: [tool.key],
        value: { text: 'loop' },
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ category: 'budget_exceeded' });
  });

  it('fails without repair when model usage exceeds cost budget', async () => {
    const costly: ModelResponse = {
      kind: 'output',
      output: { answer: 'too expensive' },
      usage: { ...usage, estimatedCostMicros: 101 },
    };
    await expect(
      runner(new MemoryAgentRunStore(), new FakeModelClient([costly])).run(sampleRequest('cost')),
    ).rejects.toMatchObject({ category: 'budget_exceeded' });
  });

  it.each(['cancelled', 'timeout'])('persists %s with no billed usage', async (category) => {
    const store = new MemoryAgentRunStore();
    const controller = new AbortController();
    const model = new FakeModelClient([
      (_request, signal) =>
        new Promise<ModelResponse>((_, reject) => {
          signal.addEventListener(
            'abort',
            () => {
              reject(new ModelClientError('cancelled', 'Cancelled.'));
            },
            { once: true },
          );
        }),
    ]);
    const call = runner(store, model).run({
      definition: definition({ limits: { ...definition().limits, timeoutMs: 20 } }),
      value: { text: category },
      signal: controller.signal,
    });
    if (category === 'cancelled') controller.abort();
    await expect(call).rejects.toMatchObject({
      category,
      ...(category === 'timeout' ? { retryable: true } : {}),
    });
    expect([...store.runs.values()]).toMatchObject([
      {
        status: category === 'cancelled' ? 'cancelled' : 'failed',
        errorCategory: category,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostMicros: 0,
        pricingVersion: 'no-calls',
      },
    ]);
  });
  it('redacts secrets from persisted model error summaries', async () => {
    const store = new MemoryAgentRunStore();
    await expect(
      runner(
        store,
        new FakeModelClient([
          new ModelClientError('temporary', 'Bearer abc123 api_key=top-secret', true),
        ]),
      ).run(sampleRequest('safe input')),
    ).rejects.toMatchObject({ category: 'temporary' });
    const persisted = JSON.stringify([...store.runs.values()]);
    expect(persisted).not.toContain('abc123');
    expect(persisted).not.toContain('top-secret');
    expect(sanitizeAgentErrorSummary('token=secret')).toBe('token=[redacted]');
  });
});

describe('registries and evaluation primitives', () => {
  it('rejects duplicate prompt versions', () => {
    const registry = new PromptRegistry();
    const prompt = {
      agentKey: 'resume-profile',
      outputSchemaVersion: 'v1',
      text: 'Extract facts.',
    };
    registry.register(prompt);
    expect(() => {
      registry.register(prompt);
    }).toThrow(/Duplicate prompt/);
    expect(() => {
      assertPromptMatchesDefinition(prompt, definition());
    }).toThrow(/does not match/);
  });

  it('evaluates exact, contains and exists assertions', () => {
    expect(
      evaluateAssertions({ role: 'Agent developer', skills: ['TypeScript'] }, [
        { path: '/role', operator: 'contains', expected: 'Agent' },
        { path: '/skills/0', operator: 'equals', expected: 'TypeScript' },
        { path: '/role', operator: 'exists' },
      ]),
    ).toEqual([]);
  });

  it('reports provider, schema and quality failures without dropping failed cases', async () => {
    let current = 0;
    const report = await runEvaluation({
      agentKey: 'test-agent',
      definitionHash: 'b'.repeat(64),
      modelConfigHash: 'a'.repeat(64),
      cases: [
        {
          id: 'pass',
          inputRef: 'pass',
          assertions: [{ path: '/ok', operator: 'equals', expected: true }],
        },
        {
          id: 'quality',
          inputRef: 'quality',
          assertions: [{ path: '/ok', operator: 'equals', expected: true }],
        },
        { id: 'schema', inputRef: 'schema', assertions: [] },
        { id: 'provider', inputRef: 'provider', assertions: [] },
      ],
      loadInput: (inputRef) => Promise.resolve(inputRef),
      invoke: (value) => {
        if (value === 'schema')
          return Promise.reject(new AgentRuntimeError('invalid_output', 'bad'));
        if (value === 'provider') return Promise.reject(new AgentRuntimeError('temporary', 'down'));
        return Promise.resolve({ ok: value === 'pass' });
      },
      now: () => ++current,
    });
    expect(report).toMatchObject({
      total: 4,
      passed: 1,
      providerFailures: 1,
      schemaFailures: 1,
      qualityFailures: 1,
    });
  });
});
