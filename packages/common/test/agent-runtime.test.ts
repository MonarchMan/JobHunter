import { assertExamples } from '../../../scripts/test/examples.js';
import { createSafeLogger, withLogContext } from '../src/logging/index.js';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  AgentRunner,
  agentDefinitionHash,
  AgentRuntimeError,
  ModelClientError,
  ModelRequestPersistenceError,
  PromptRegistry,
  SkillRegistry,
  skillToolId,
  ToolRegistry,
  assertPromptMatchesDefinition,
  canonicalJson,
  defineAgent,
  evaluateAssertions,
  hashCanonical,
  runEvaluation,
  sanitizeAgentErrorSummary,
  type AgentDefinition,
  type AgentRunRecord,
  type AgentRunStore,
  type ModelClient,
  type ModelRequest,
  type ModelResponse,
  type ToolCallRecord,
} from '../src/agent/index.js';

/** 构造测试输入或执行断言的辅助逻辑。 */
class MemoryStore implements AgentRunStore {
  public saveModelRequest(): void {
    /* 请求落库语义由 SQLite 集成测试覆盖。 */
  }
  public restartFailed(cacheKey: string, startedAt: number): AgentRunRecord | null {
    const previous = [...this.runs.values()].find(
      (run) => run.cacheKey === cacheKey && (run.status === 'failed' || run.status === 'cancelled'),
    );
    if (!previous) return null;
    this.runs.set(previous.id, {
      ...previous,
      status: 'running',
      startedAt,
      finishedAt: null,
      output: null,
      outputHash: null,
      errorCategory: null,
      errorSummary: null,
    });
    return previous;
  }
  public nextToolSequence(id: string): number {
    return this.toolCalls.filter((call) => call.agentRunId === id).length;
  }
  /** 测试替身保留失败缓存审计。 */
  public invalidateSucceeded(id: string): void {
    const record = this.required(id);
    this.runs.set(id, { ...record, status: 'failed', errorCategory: 'invalid_output' });
  }
  public readonly runs = new Map<string, AgentRunRecord>();
  public readonly toolCalls: ToolCallRecord[] = [];

  public findSucceeded(cacheKey: string): AgentRunRecord | null {
    return (
      [...this.runs.values()].find(
        (run) => run.cacheKey === cacheKey && run.status === 'succeeded',
      ) ?? null
    );
  }

  /** 执行测试替身或时钟的操作。 */
  public get(id: string): AgentRunRecord | null {
    return this.runs.get(id) ?? null;
  }

  /** 执行测试替身或时钟的操作。 */
  public createRunning(record: AgentRunRecord): void {
    this.runs.set(record.id, record);
  }

  /** 执行测试替身或时钟的操作。 */
  public completeSucceeded(
    input: Parameters<AgentRunStore['completeSucceeded']>[0],
  ): ReturnType<AgentRunStore['completeSucceeded']> {
    const winner = this.findSucceeded(input.cacheKey);
    if (winner) return { kind: 'race', record: winner };
    const current = this.required(input.id);
    const record: AgentRunRecord = {
      ...current,
      status: 'succeeded',
      cacheKey: input.cacheKey,
      output: input.output,
      outputHash: input.outputHash,
      ...input.usage,
      errorCategory: null,
      errorSummary: null,
      finishedAt: input.finishedAt,
    };
    this.runs.set(record.id, record);
    return { kind: 'stored', record };
  }

  /** 执行测试替身或时钟的操作。 */
  public completeFailed(input: Parameters<AgentRunStore['completeFailed']>[0]): AgentRunRecord {
    const current = this.required(input.id);
    const record: AgentRunRecord = {
      ...current,
      status: input.status,
      errorCategory: input.category,
      errorSummary: input.summary,
      ...input.usage,
      finishedAt: input.finishedAt,
    };
    this.runs.set(record.id, record);
    return record;
  }

  /** 执行测试替身或时钟的操作。 */
  public saveToolCall(record: ToolCallRecord): void {
    this.toolCalls.push(record);
  }

  /** 测试辅助类的内部实现。 */
  private required(id: string): AgentRunRecord {
    const run = this.runs.get(id);
    if (!run) throw new TypeError('Run not found.');
    return run;
  }
}

/** 构造测试输入或执行断言的辅助逻辑。 */
type QueuedStep =
  | ModelResponse
  | ModelClientError
  | ((request: ModelRequest, signal: AbortSignal) => Promise<ModelResponse> | ModelResponse);

/** 构造测试输入或执行断言的辅助逻辑。 */
class QueueModel implements ModelClient {
  public readonly metadata = {
    provider: 'test',
    model: 'queue',
    config: { temperature: 0 },
    costCurrency: 'USD',
    pricingVersion: 'test-v1',
  };
  public readonly requests: ModelRequest[] = [];
  readonly #steps: QueuedStep[];

  /** 执行测试替身或时钟的操作。 */
  public constructor(steps: readonly QueuedStep[]) {
    this.#steps = [...steps];
  }

  public async complete(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse> {
    this.requests.push(request);
    const step = this.#steps.shift();
    if (!step) throw new ModelClientError('configuration', 'No queued response.');
    if (step instanceof ModelClientError) throw step;
    return typeof step === 'function' ? step(request, signal) : step;
  }
}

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
function runner(store: MemoryStore, model: ModelClient, tools?: ToolRegistry): AgentRunner {
  let now = 1_000;
  return new AgentRunner({
    store,
    model,
    ...(tools ? { tools } : {}),
    createId: () => `id-${String(++nextId)}`,
    now: () => ++now,
  });
}

describe('agent runtime', () => {
  it('loads only an authorized skill on demand and isolates recovery by its contents', async () => {
    const id = 'interview';
    const key = skillToolId(id);
    const call: ModelResponse = {
      kind: 'tool_calls',
      calls: [{ id: 'load', toolKey: key, input: {} }],
      usage,
    };
    const model = new QueueModel([call, call, output('done'), output('updated')]);
    const store = new MemoryStore();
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
    const store = new MemoryStore();
    const original = new ModelClientError('temporary', 'synthetic model failure', true);
    const persistenceError = new Error('synthetic run audit failure');
    store.completeFailed = () => {
      throw persistenceError;
    };
    await expect(
      runner(store, new QueueModel([original])).run({
        definition: definition(),
        value: { text: 'fixture' },
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({
      category: 'temporary',
      cause: expect.objectContaining({ errors: [original, persistenceError] }) as unknown,
    });
  });
  assertExamples([false, true])(
    'preserves tool failures even when failure recording also fails (%s)',
    async (recordFails) => {
      const store = new MemoryStore();
      const original = new Error('synthetic tool failure');
      const persistenceError = new Error('synthetic tool audit failure');
      if (recordFails)
        store.saveToolCall = () => {
          throw persistenceError;
        };
      const model = new QueueModel([
        { kind: 'tool_calls', calls: [{ id: 'call-1', toolKey: 'lookup', input: {} }], usage },
      ]);
      const tool = {
        key: 'lookup',
        description: 'Read a synthetic record.',
        readOnly: true as const,
        inputSchema: z.object({}),
        outputSchema: z.object({}),
        summarizeInput: () => ({}),
        summarizeOutput: () => ({}),
        execute: () => Promise.reject(original),
      };
      await expect(
        runner(store, model, new ToolRegistry([tool])).run({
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
    const store = new MemoryStore();
    const model = new QueueModel([output('first'), output('fresh')]);
    const runtime = runner(store, model);
    const request = {
      definition: definition(),
      value: { text: 'same' },
      signal: new AbortController().signal,
      execution: { taskId: 'task-1', stepKey: 'step-1', resourceKey: 'resource-1' },
    };
    const first = await runtime.runStep(request);
    store.runs.set(first.run.id, { ...first.run, output: null });
    const result = await runtime.runStep(request);
    expect(result.output.answer).toBe('fresh');
    expect(result.run.id).toBe(first.run.id);
    expect(model.requests).toHaveLength(2);
  });

  it('isolates recovery by task, step, resource and input', async () => {
    const store = new MemoryStore();
    const model = new QueueModel([
      output('first'),
      output('task'),
      output('step'),
      output('resource'),
      output('input'),
    ]);
    const runtime = runner(store, model);
    const request = {
      definition: definition(),
      value: { text: 'same' },
      signal: new AbortController().signal,
      execution: { taskId: 'task-1', stepKey: 'step-1', resourceKey: 'resource-1' },
    };
    const first = await runtime.runStep(request);
    expect((await runtime.runStep(request)).run.id).toBe(first.run.id);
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
    expect(model.requests).toHaveLength(5);
    expect(store.runs.size).toBe(5);
  });

  it('reuses the failed ID and accumulates billable failed attempts', async () => {
    const store = new MemoryStore();
    const runtime = runner(store, new QueueModel([output(42), output(42), output('ok')]));
    const request = {
      definition: definition(),
      value: { text: 'retry-priced' },
      signal: new AbortController().signal,
      execution: { taskId: 'task-1', stepKey: 'test', resourceKey: 'one' },
    };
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
    const store = new MemoryStore();
    const runtime = runner(
      store,
      new QueueModel([output(42), output(42), output('ok'), output('new')]),
    );
    const request = {
      definition: definition(),
      value: { text: 'private' },
      signal: new AbortController().signal,
    };
    await expect(runtime.run(request)).rejects.toThrow();
    const failedId = [...store.runs.keys()][0];
    expect((await runtime.run(request)).run.id).not.toBe(failedId);
    expect((await runtime.run(request)).output.answer).toBe('new');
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
      new MemoryStore(),
      new QueueModel([
        {
          ...unparsed('private-body'),
          usage: { ...usage, billing: { ...base, requestId: 'rejected' } },
        },
        output('ok'),
      ]),
    );
    await withLogContext(
      {},
      () =>
        runtime.run({
          definition: definition(),
          value: { text: 'test' },
          signal: new AbortController().signal,
        }),
      logger,
    );
    await logger.close();
    const rejected = lines.find((line) => line.includes('model.output.rejected'));
    expect(rejected).toContain('"modelRequestId":"rejected"');
    expect(lines.join('')).not.toContain('private-body');
  });
  it('keeps ledger failure terminal when the Agent timeout fires first', async () => {
    const model = new QueueModel([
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
      runner(new MemoryStore(), model).run({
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
      new MemoryStore(),
      new QueueModel([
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
      withLogContext(
        {},
        () =>
          runtime.run({
            definition: definition(),
            value: { text: 'private-input' },
            signal: new AbortController().signal,
          }),
        logger,
      );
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
      const store = new MemoryStore();
      const storage = new Error('write failed');
      let writes = 0;
      store.saveModelRequest = () => {
        if (++writes === (phase === 'transport' ? 1 : 2)) throw storage;
      };
      const transport = new ModelClientError('temporary', 'connection lost', true);
      transport.usage = { ...usage, billing: { ...base, requestId: 'req' } };
      const model = new QueueModel([
        phase === 'transport' ? transport : { ...output(42), usage: transport.usage },
      ]);
      const failure: unknown = await runner(store, model)
        .run({
          definition: definition(),
          value: { text: 'test' },
          signal: new AbortController().signal,
        })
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
    const store = new MemoryStore();
    const second = {
      ...base,
      requestedAt: Date.parse('2026-10-30T04:00:01Z'),
      totalCostMicros: 2,
      outputCostMicros: 1,
      pricingVersion: 'off-peak',
      period: 'off-peak' as const,
    };
    const model = new QueueModel([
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
    const result = await runner(store, model).run({
      definition: definition(),
      value: { text: 'test' },
      signal: new AbortController().signal,
    });
    expect(result.run.estimatedCostMicros).toBe(5);
    expect(result.run.billingCalls).toMatchObject([base, second]);
    expect(result.run.pricingVersion).toBe('peak,off-peak');
  });
  it('defines agents without manually maintained versions', () => {
    expect(definition()).not.toHaveProperty('version');
    expect(definition()).not.toHaveProperty('promptVersion');
  });

  it('repairs business validation before caching and rejects bad cached output', async () => {
    const store = new MemoryStore();
    const model = new QueueModel([output('bad'), output('valid'), output('valid')]);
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
    const store = new MemoryStore();
    const model = new QueueModel([output(42), output('bad')]);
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
  it('canonicalizes input and hashes object key order consistently', () => {
    expect(canonicalJson({ b: 2, a: { y: 1, x: 0 } })).toBe('{"a":{"x":0,"y":1},"b":2}');
    expect(hashCanonical({ b: 2, a: 1 })).toBe(hashCanonical({ a: 1, b: 2 }));
  });

  it('uses only successful versioned cache entries', async () => {
    const store = new MemoryStore();
    const model = new QueueModel([output('first')]);
    const runtime = runner(store, model);
    const signal = new AbortController().signal;

    const first = await runtime.runStep({
      definition: definition(),
      value: { text: 'hello' },
      signal,
      execution: { taskId: 'task-1', stepKey: 'test', resourceKey: 'one' },
    });
    const replay = await runtime.runStep({
      definition: definition(),
      value: { text: 'hello' },
      signal,
      execution: { taskId: 'task-1', stepKey: 'test', resourceKey: 'one' },
    });

    expect(first.cacheHit).toBe(false);
    expect(replay.cacheHit).toBe(true);
    expect(replay.output.answer).toBe('first');
    expect(model.requests).toHaveLength(1);
    expect(store.runs).toHaveLength(1);
  });

  it('persists only the validated output hash for ordinary calls', async () => {
    const store = new MemoryStore();
    const model = new QueueModel([output('first'), output('second')]);
    const runtime = runner(store, model);
    const sensitive = definition();
    const request = {
      definition: sensitive,
      value: { text: 'private mail body' },
      signal: new AbortController().signal,
    };

    const first = await runtime.run(request);
    const second = await runtime.run(request);

    expect(first.output.answer).toBe('first');
    expect(second.output.answer).toBe('second');
    expect(first.cacheHit).toBe(false);
    expect(second.cacheHit).toBe(false);
    expect(model.requests).toHaveLength(2);
    expect([...store.runs.values()]).toHaveLength(2);
    for (const record of store.runs.values()) {
      expect(record.output).toBeNull();
      expect(record.outputHash).toMatch(/^[a-f0-9]{64}$/u);
    }
  });

  it('changes the cache key when prompt content changes', async () => {
    const store = new MemoryStore();
    const model = new QueueModel([output('one'), output('two')]);
    const runtime = runner(store, model);
    const signal = new AbortController().signal;
    const first = await runtime.runStep({
      definition: definition(),
      value: { text: 'same' },
      signal,
      execution: { taskId: 'task-1', stepKey: 'test', resourceKey: 'one' },
    });
    const second = await runtime.runStep({
      definition: definition({ systemPrompt: 'Changed prompt content.' }),
      value: { text: 'same' },
      signal,
      execution: { taskId: 'task-1', stepKey: 'test', resourceKey: 'one' },
    });
    expect(second.run.cacheKey).not.toBe(first.run.cacheKey);
    expect(model.requests).toHaveLength(2);
  });

  it('isolates schemas and execution limits by content without a version bump', () => {
    const original = agentDefinitionHash(definition());
    expect(agentDefinitionHash(definition())).toBe(original);
    expect(
      agentDefinitionHash(
        definition({ outputSchema: z.object({ answer: z.string().min(5) }).strict() }),
      ),
    ).not.toBe(original);
    expect(
      agentDefinitionHash(
        definition({ inputSchema: z.object({ text: z.string().min(5) }).strict() }),
      ),
    ).not.toBe(original);
    expect(
      agentDefinitionHash(definition({ limits: { ...definition().limits, maxSteps: 4 } })),
    ).not.toBe(original);
  });

  it('retains a failed run and permits the same cache key to succeed later', async () => {
    const store = new MemoryStore();
    const failedModel = new QueueModel([
      new ModelClientError('rate_limited', 'Rate limited.', true),
    ]);
    await expect(
      runner(store, failedModel).runStep({
        definition: definition(),
        value: { text: 'retry' },
        signal: new AbortController().signal,
        execution: { taskId: 'task-1', stepKey: 'test', resourceKey: 'one' },
      }),
    ).rejects.toMatchObject({ category: 'rate_limited', retryable: true });

    const success = await runner(store, new QueueModel([output('ok')])).runStep({
      definition: definition(),
      value: { text: 'retry' },
      signal: new AbortController().signal,
      execution: { taskId: 'task-1', stepKey: 'test', resourceKey: 'one' },
    });
    expect(success.output.answer).toBe('ok');
    expect([...store.runs.values()].map((run) => run.status)).toEqual(['succeeded']);
  });

  it('repairs invalid structured output exactly once without tools', async () => {
    const store = new MemoryStore();
    const model = new QueueModel([output(42), output('repaired')]);
    const result = await runner(store, model).run({
      definition: definition(),
      value: { text: 'repair' },
      signal: new AbortController().signal,
    });
    expect(result.output.answer).toBe('repaired');
    expect(model.requests).toHaveLength(2);
    expect(model.requests[1]?.repair).toBeDefined();
    expect(model.requests[1]?.tools).toEqual([]);
  });

  it('uses the same single repair budget for non-JSON model content', async () => {
    const store = new MemoryStore();
    const model = new QueueModel([unparsed('not json'), output('repaired')]);
    const result = await runner(store, model).run({
      definition: definition(),
      value: { text: 'repair invalid json' },
      signal: new AbortController().signal,
    });

    expect(result.output.answer).toBe('repaired');
    expect(model.requests).toHaveLength(2);
    expect(model.requests[1]?.repair).toEqual({
      invalidOutput: 'not json',
      validationSummary: '<root>: invalid_json',
    });
    expect(model.requests[1]?.tools).toEqual([]);
  });

  it('fails after one repair when the repaired response is still not JSON', async () => {
    const store = new MemoryStore();
    const model = new QueueModel([unparsed('first invalid'), unparsed('second invalid')]);

    await expect(
      runner(store, model).run({
        definition: definition(),
        value: { text: 'bounded repair' },
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ category: 'invalid_output' });
    expect(model.requests).toHaveLength(2);
  });

  it('rejects a tool that is not in the definition whitelist', async () => {
    const store = new MemoryStore();
    const model = new QueueModel([
      {
        kind: 'tool_calls',
        calls: [{ id: 'call-1', toolKey: 'shell', input: {} }],
        usage,
      },
    ]);
    await expect(
      runner(store, model).run({
        definition: definition(),
        value: { text: 'tool' },
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ category: 'tool_error' });
    expect(store.toolCalls).toHaveLength(0);
  });

  it('repairs with tool evidence under per-response output limits and records only redacted summaries', async () => {
    const store = new MemoryStore();
    const model = new QueueModel([
      {
        kind: 'tool_calls',
        calls: [{ id: 'call-1', toolKey: 'lookup', input: { id: 'secret-id' } }],
        text: 'Look up the evidence.',
        usage,
      },
      output(42),
      output('done'),
    ]);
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
    const tool = {
      key: 'lookup',
      description: 'Read a synthetic record.',
      readOnly: true,
      inputSchema: z.object({ id: z.string() }).strict(),
      outputSchema: z.object({ id: z.string() }),
      summarizeInput: () => ({}),
      summarizeOutput: () => ({}),
      execute: (value: { id: string }) => Promise.resolve(value),
    };
    tools.register(tool);
    tools.register({ ...tool, key: 'other' });
    const model = new QueueModel([
      output('authorized'),
      {
        kind: 'tool_calls',
        calls: [{ id: 'call-1', toolKey: 'lookup', input: { id: 'x' } }],
        usage,
      },
    ]);
    const store = new MemoryStore();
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
    const tool = {
      key: 'lookup',
      description: 'Read.',
      readOnly: true as const,
      inputSchema: z.object({ id: z.string() }),
      outputSchema: z.object({ value: z.string() }),
      summarizeInput: () => ({}),
      summarizeOutput: () => ({}),
      execute: () => Promise.resolve({ value: 'x' }),
    };
    await expect(
      runner(new MemoryStore(), new QueueModel([call, call]), new ToolRegistry([tool])).run({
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
      runner(new MemoryStore(), new QueueModel([costly])).run({
        definition: definition(),
        value: { text: 'cost' },
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ category: 'budget_exceeded' });
  });

  it('enforces cancellation and timeout while preserving classified run records', async () => {
    const waitingStep = (_request: ModelRequest, signal: AbortSignal): Promise<ModelResponse> =>
      new Promise((_resolve, reject) => {
        signal.addEventListener(
          'abort',
          () => {
            reject(new ModelClientError('cancelled', 'Cancelled.'));
          },
          { once: true },
        );
      });

    const cancelledStore = new MemoryStore();
    const controller = new AbortController();
    const cancelled = runner(cancelledStore, new QueueModel([waitingStep])).run({
      definition: definition(),
      value: { text: 'cancel' },
      signal: controller.signal,
    });
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ category: 'cancelled' });
    expect([...cancelledStore.runs.values()][0]?.status).toBe('cancelled');

    const timeoutStore = new MemoryStore();
    await expect(
      runner(timeoutStore, new QueueModel([waitingStep])).run({
        definition: definition({ limits: { ...definition().limits, timeoutMs: 20 } }),
        value: { text: 'timeout' },
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ category: 'timeout', retryable: true });
    expect([...timeoutStore.runs.values()][0]).toMatchObject({
      status: 'failed',
      errorCategory: 'timeout',
    });
    // 未发生模型调用的取消/超时运行成本是 0
    expect([...cancelledStore.runs.values()][0]).toMatchObject({
      status: 'cancelled',
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostMicros: 0,
      pricingVersion: 'no-calls',
    });
    expect([...timeoutStore.runs.values()][0]).toMatchObject({
      estimatedCostMicros: 0,
      pricingVersion: 'no-calls',
    });
  });

  it('does not persist input or prompt content in run records', async () => {
    const store = new MemoryStore();
    const secret = 'private-resume-body@example.com';
    await runner(store, new QueueModel([output('ok')])).run({
      definition: definition(),
      value: { text: secret },
      signal: new AbortController().signal,
    });
    expect(JSON.stringify([...store.runs.values()])).not.toContain(secret);
    expect(JSON.stringify([...store.runs.values()])).not.toContain('supplied input');
  });

  it('redacts secrets from persisted model error summaries', async () => {
    const store = new MemoryStore();
    await expect(
      runner(
        store,
        new QueueModel([
          new ModelClientError('temporary', 'Bearer abc123 api_key=top-secret', true),
        ]),
      ).run({
        definition: definition(),
        value: { text: 'safe input' },
        signal: new AbortController().signal,
      }),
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

  it('exposes classified runtime errors', () => {
    expect(new AgentRuntimeError('temporary', 'Temporary.', true)).toMatchObject({
      category: 'temporary',
      retryable: true,
    });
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
