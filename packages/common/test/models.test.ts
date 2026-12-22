import { assertExamples } from '../../../scripts/test/examples.js';
import { describe, expect, it } from 'vitest';
import { ModelClientError } from '@jobhunter/common/agent';
import { resolveAppConfig, resolveBootstrapConfig } from '../src/config/index.js';
import {
  AnthropicModelClient,
  createAppModelClient,
  createConfiguredModelClient,
  modelClientOptions,
  FakeModelClient,
  ModelProviderRegistry,
  OpenAiCompatibleModelClient,
} from '../src/models/index.js';

const usage = { inputTokens: 1, outputTokens: 1, estimatedCostMicros: 0 };
const request = {
  systemPrompt: 'test',
  input: { value: 1 },
  outputSchemaName: 'Output',
  outputJsonSchema: { type: 'object' },
  maxOutputTokens: 10,
  tools: [],
};

/** 构造测试输入或执行断言的辅助逻辑。 */
function requestUrl(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

/** 构造测试输入或执行断言的辅助逻辑。 */
function requestBody(init: RequestInit | undefined): Record<string, unknown> {
  if (typeof init?.body !== 'string') throw new TypeError('Expected a JSON request body.');
  return JSON.parse(init.body) as Record<string, unknown>;
}

describe('model clients', () => {
  it('应用入口共用模型参数，区分缺省价格、免费价格和自定义价格', () => {
    const bootstrap = resolveBootstrapConfig({ cwd: process.cwd(), environment: {} });
    expect(createAppModelClient(resolveAppConfig({ bootstrap, environment: {} }))).toBeNull();
    const config = resolveAppConfig({
      bootstrap,
      environment: {
        MODEL: 'fixture',
        API_KEY: 'fixture-key',
        BASE_URL: 'https://gateway.example.test/anthropic',
        MODEL_CACHE_READ_COST_PER_MILLION: '0',
        MODEL_CACHE_WRITE_1H_COST_PER_MILLION: '2',
      },
    });
    expect(modelClientOptions(config)).toMatchObject({
      pricingDataRoot: config.bootstrap.dataRoot.value,
      model: 'fixture',
      provider: 'anthropic',
      cacheReadPrice: 0,
      cacheWritePrice: undefined,
      cacheWrite1hPrice: 2,
    });
    expect(createAppModelClient(config)?.metadata.model).toBe('fixture');
  });
  it.each(['openai', 'anthropic'] as const)(
    'preserves the contract prefix across %s tool and repair requests',
    async (protocol) => {
      const anthropic = protocol === 'anthropic';
      const bodies: Record<string, unknown>[] = [];
      const Client = anthropic ? AnthropicModelClient : OpenAiCompatibleModelClient;
      const client = new Client({
        baseUrl: 'https://fixture.test',
        apiKey: 'fixture',
        model: 'fixture',
        fetchImplementation: (_url, init) => {
          bodies.push(requestBody(init));
          return Promise.resolve(
            Response.json(
              anthropic
                ? { content: [{ type: 'text', text: '{}' }], stop_reason: 'end_turn' }
                : { choices: [{ message: { content: '{}' } }] },
            ),
          );
        },
      });
      await client.complete(
        {
          ...request,
          tools: [
            { key: 'search', description: 'Search by term', inputJsonSchema: { type: 'object' } },
          ],
          toolRounds: [
            {
              text: 'Compare two sources.',
              results: [
                { callId: 'a', toolKey: 'search', input: { q: 'first' }, output: 1 },
                { callId: 'b', toolKey: 'search', input: { q: 'second' }, output: 2 },
              ],
            },
            { results: [{ callId: 'c', toolKey: 'search', input: { q: 'followup' }, output: 3 }] },
          ],
        },
        new AbortController().signal,
      );
      const outputContract = {
        name: request.outputSchemaName,
        jsonSchema: request.outputJsonSchema,
        ...(anthropic
          ? { instruction: 'Return only the JSON value that satisfies this schema.' }
          : {}),
      };
      const userMessage = {
        role: 'user',
        content: JSON.stringify({ outputContract, input: request.input }),
      };
      expect(bodies[0]?.messages).toEqual(
        anthropic
          ? [
              userMessage,
              {
                role: 'assistant',
                content: [
                  { type: 'text', text: 'Compare two sources.' },
                  { type: 'tool_use', id: 'a', name: 'search', input: { q: 'first' } },
                  { type: 'tool_use', id: 'b', name: 'search', input: { q: 'second' } },
                ],
              },
              {
                role: 'user',
                content: [
                  { type: 'tool_result', tool_use_id: 'a', content: '1' },
                  { type: 'tool_result', tool_use_id: 'b', content: '2' },
                ],
              },
              {
                role: 'assistant',
                content: [{ type: 'tool_use', id: 'c', name: 'search', input: { q: 'followup' } }],
              },
              { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c', content: '3' }] },
            ]
          : [
              expect.objectContaining({ role: 'system' }),
              userMessage,
              {
                role: 'assistant',
                content: 'Compare two sources.',
                tool_calls: [
                  {
                    type: 'function',
                    id: 'a',
                    function: { name: 'search', arguments: '{"q":"first"}' },
                  },
                  {
                    type: 'function',
                    id: 'b',
                    function: { name: 'search', arguments: '{"q":"second"}' },
                  },
                ],
              },
              { role: 'tool', tool_call_id: 'a', content: '1' },
              { role: 'tool', tool_call_id: 'b', content: '2' },
              {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    type: 'function',
                    id: 'c',
                    function: { name: 'search', arguments: '{"q":"followup"}' },
                  },
                ],
              },
              { role: 'tool', tool_call_id: 'c', content: '3' },
            ],
      );
      const input = { value: 2 };
      const repair = { invalidOutput: 'invalid', validationSummary: 'Expected an object.' };
      await client.complete({ ...request, input, repair }, new AbortController().signal);
      expect(bodies[1]?.messages).toContainEqual({
        role: 'user',
        content: JSON.stringify({ outputContract, input, repair }),
      });
    },
  );

  it('runs deterministic queued responses and records requests', async () => {
    const client = new FakeModelClient([{ kind: 'output', output: { ok: true }, usage }]);
    await expect(client.complete(request, new AbortController().signal)).resolves.toMatchObject({
      kind: 'output',
      output: { ok: true },
    });
    expect(client.requests).toEqual([request]);
    expect(client.remainingSteps).toBe(0);
  });

  it('maps configured fake errors without hiding their category', async () => {
    const client = new FakeModelClient([new ModelClientError('rate_limited', 'Limited.', true)]);
    await expect(client.complete(request, new AbortController().signal)).rejects.toMatchObject({
      category: 'rate_limited',
      retryable: true,
    });
  });

  it('registers model factories without requiring a provider at startup', () => {
    const registry = new ModelProviderRegistry();
    expect(registry.has('fake')).toBe(false);
    registry.register('fake', () => new FakeModelClient([]));
    expect(registry.create('fake', {}).metadata.provider).toBe('fake');
    expect(() => {
      registry.register('fake', () => new FakeModelClient([]));
    }).toThrow(/Duplicate/);
  });
});

describe('Anthropic model client', () => {
  it('maps Messages structured output and uses Anthropic authentication', async () => {
    let body: Record<string, unknown> | undefined;
    const client = new AnthropicModelClient({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'anthropic-secret',
      model: 'claude-test',
      fetchImplementation: (input, init) => {
        expect(requestUrl(input)).toBe('https://api.anthropic.com/v1/messages');
        expect(init?.headers).toMatchObject({
          'x-api-key': 'anthropic-secret',
          'anthropic-version': '2023-06-01',
        });
        body = requestBody(init);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              content: [{ type: 'text', text: '{"ok":true}' }],
              stop_reason: 'end_turn',
              usage: { input_tokens: 3, output_tokens: 2 },
            }),
            { status: 200 },
          ),
        );
      },
    });

    await expect(client.complete(request, new AbortController().signal)).resolves.toMatchObject({
      kind: 'output',
      output: { ok: true },
      // 未配置报价时请求缺价，运行合计仍必须标为未知。
      usage: { inputTokens: 3, outputTokens: 2, estimatedCostMicros: null },
    });
    expect(body).toMatchObject({
      model: 'claude-test',
      system: 'test',
      output_config: { format: { type: 'json_schema', schema: { type: 'object' } } },
    });
    expect(JSON.stringify(client.metadata)).not.toContain('anthropic-secret');
  });

  it('maps Anthropic tool_use blocks to model tool calls', async () => {
    const inputJsonSchema = {
      type: 'object',
      properties: { id: { type: 'integer' } },
      required: ['id'],
      additionalProperties: false,
    };
    const client = new AnthropicModelClient({
      baseUrl: 'https://gateway.example.test/anthropic/',
      apiKey: 'anthropic-secret',
      model: 'claude-test',
      fetchImplementation: (input, init) => {
        expect(requestUrl(input)).toBe('https://gateway.example.test/anthropic/v1/messages');
        expect(requestBody(init)).toMatchObject({
          tools: [{ name: 'lookup', description: 'Look up data', input_schema: inputJsonSchema }],
        });
        return Promise.resolve(
          new Response(
            JSON.stringify({
              content: [{ type: 'tool_use', id: 'tool-1', name: 'lookup', input: { id: 7 } }],
              stop_reason: 'tool_use',
              usage: { input_tokens: 4, output_tokens: 1 },
            }),
            { status: 200 },
          ),
        );
      },
    });

    await expect(
      client.complete(
        { ...request, tools: [{ key: 'lookup', description: 'Look up data', inputJsonSchema }] },
        new AbortController().signal,
      ),
    ).resolves.toMatchObject({
      kind: 'tool_calls',
      calls: [{ id: 'tool-1', toolKey: 'lookup', input: { id: 7 } }],
    });
  });

  it('retries without structured output when an Anthropic-compatible gateway rejects it', async () => {
    const bodies: Record<string, unknown>[] = [];
    const client = new AnthropicModelClient({
      baseUrl: 'https://gateway.example.test',
      apiKey: 'anthropic-secret',
      model: 'claude-test',
      fetchImplementation: (_input, init) => {
        bodies.push(requestBody(init));
        return Promise.resolve(
          bodies.length === 1
            ? new Response('{}', { status: 400 })
            : new Response(
                JSON.stringify({
                  content: [{ type: 'text', text: '{"ok":true}' }],
                  stop_reason: 'end_turn',
                  usage: { input_tokens: 1, output_tokens: 1 },
                }),
                { status: 200 },
              ),
        );
      },
    });

    await expect(client.complete(request, new AbortController().signal)).resolves.toMatchObject({
      kind: 'output',
      output: { ok: true },
    });
    expect(bodies[0]).toHaveProperty('output_config');
    expect(bodies[1]).not.toHaveProperty('output_config');
  });

  it('reuses the negotiated Anthropic output mode instead of probing again', async () => {
    const bodies: Record<string, unknown>[] = [];
    const client = new AnthropicModelClient({
      baseUrl: 'https://gateway.example.test',
      apiKey: 'anthropic-secret',
      model: 'claude-test',
      fetchImplementation: (_input, init) => {
        bodies.push(requestBody(init));
        return Promise.resolve(
          bodies.length === 1
            ? new Response('{}', { status: 400 })
            : new Response(
                JSON.stringify({
                  content: [{ type: 'text', text: '{"ok":true}' }],
                  stop_reason: 'end_turn',
                  usage: { input_tokens: 1, output_tokens: 1 },
                }),
                { status: 200 },
              ),
        );
      },
    });

    await client.complete(request, new AbortController().signal);
    await client.complete(request, new AbortController().signal);
    expect(bodies.length).toBe(3);
    expect(bodies[0]).toHaveProperty('output_config');
    expect(bodies[1]).not.toHaveProperty('output_config');
    expect(bodies[2]).not.toHaveProperty('output_config');
  });

  it('classifies Anthropic refusals and rate limits', async () => {
    const create = (response: Response): AnthropicModelClient =>
      new AnthropicModelClient({
        baseUrl: 'https://api.anthropic.com/v1',
        apiKey: 'anthropic-secret',
        model: 'claude-test',
        fetchImplementation: () => Promise.resolve(response),
      });
    await expect(
      create(new Response('upstream secret', { status: 429 })).complete(
        request,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ category: 'rate_limited', retryable: true });
    await expect(
      create(
        new Response(
          JSON.stringify({
            content: [{ type: 'text', text: 'refused' }],
            stop_reason: 'refusal',
            usage: { input_tokens: 1, output_tokens: 1 },
          }),
          { status: 200 },
        ),
      ).complete(request, new AbortController().signal),
    ).rejects.toMatchObject({ category: 'content_rejected', retryable: false });
  });

  it('creates the configured provider without changing OpenAI compatibility', () => {
    expect(
      createConfiguredModelClient({
        provider: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        apiKey: 'secret',
        model: 'claude-test',
      }).metadata.provider,
    ).toBe('anthropic');
    expect(
      createConfiguredModelClient({
        provider: 'openai-compatible',
        baseUrl: 'https://models.example.test/v1',
        apiKey: 'secret',
        model: 'test-model',
      }).metadata.provider,
    ).toBe('openai-compatible');
  });
});

describe('OpenAI-compatible model client', () => {
  it('maps a structured Chat Completions response without exposing its API key', async () => {
    const fetchImplementation: typeof fetch = (input, init): Promise<Response> => {
      const target = input instanceof Request ? input.url : input.toString();
      expect(target).toBe('https://models.example.test/v1/chat/completions');
      expect(init?.headers).toMatchObject({ authorization: 'Bearer test-secret' });
      return Promise.resolve(
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }],
            usage: { prompt_tokens: 3, completion_tokens: 2 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
    };
    const client = new OpenAiCompatibleModelClient({
      baseUrl: 'https://models.example.test/v1/',
      apiKey: 'test-secret',
      model: 'test-model',
      fetchImplementation,
    });

    await expect(client.complete(request, new AbortController().signal)).resolves.toMatchObject({
      kind: 'output',
      output: { ok: true },
      usage: { inputTokens: 3, outputTokens: 2, estimatedCostMicros: null },
    });
    expect(JSON.stringify(client.metadata)).not.toContain('test-secret');
  });

  it('disables DeepSeek v4 reasoning so structured extraction can finish promptly', async () => {
    let body: Record<string, unknown> | undefined;
    const client = new OpenAiCompatibleModelClient({
      baseUrl: 'https://api.deepseek.com',
      apiKey: 'test-secret',
      model: 'deepseek-v4-flash',
      fetchImplementation: (_input, init) => {
        body = requestBody(init);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }],
            }),
            { status: 200 },
          ),
        );
      },
    });

    await client.complete(request, new AbortController().signal);
    expect(body?.thinking).toEqual({ type: 'disabled' });
    expect(body?.response_format).toEqual({ type: 'json_object' });
  });

  it('normalizes a whole-response JSON code fence without weakening schema validation', async () => {
    const client = new OpenAiCompatibleModelClient({
      baseUrl: 'https://models.example.test/v1',
      apiKey: 'test-secret',
      model: 'test-model',
      fetchImplementation: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              choices: [
                { finish_reason: 'stop', message: { content: '```json\n{"ok":true}\n```' } },
              ],
            }),
            { status: 200 },
          ),
        ),
    });

    await expect(client.complete(request, new AbortController().signal)).resolves.toMatchObject({
      kind: 'output',
      output: { ok: true },
    });
  });

  assertExamples(['plain text', ''])(
    'returns unparsed output for one Runner repair: %j',
    async (content) => {
      const client = new OpenAiCompatibleModelClient({
        baseUrl: 'https://api.deepseek.com',
        apiKey: 'test-secret',
        model: 'deepseek-v4-flash',
        fetchImplementation: () =>
          Promise.resolve(
            new Response(
              JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }),
              { status: 200 },
            ),
          ),
      });

      await expect(client.complete(request, new AbortController().signal)).resolves.toMatchObject({
        kind: 'unparsed_output',
        text: content,
        // 响应缺少 usage 时账单无法定价，运行合计仍必须标为未知。
        usage: { inputTokens: 0, outputTokens: 0, estimatedCostMicros: null },
      });
    },
  );

  it('classifies authentication and rate-limit responses safely', async () => {
    const create = (status: number): OpenAiCompatibleModelClient =>
      new OpenAiCompatibleModelClient({
        baseUrl: 'https://models.example.test/v1',
        apiKey: 'test-secret',
        model: 'test-model',
        fetchImplementation: () =>
          Promise.resolve(new Response('secret upstream body', { status })),
      });
    await expect(create(401).complete(request, new AbortController().signal)).rejects.toMatchObject(
      {
        category: 'invalid_auth',
        retryable: false,
      },
    );
    await expect(create(429).complete(request, new AbortController().signal)).rejects.toMatchObject(
      {
        category: 'rate_limited',
        retryable: true,
      },
    );
  });

  it('remembers a negotiated JSON mode instead of probing json_schema on every request', async () => {
    const bodies: Record<string, unknown>[] = [];
    const client = new OpenAiCompatibleModelClient({
      baseUrl: 'https://gateway.example.test/v1',
      apiKey: 'test-secret',
      model: 'test-model',
      fetchImplementation: (_input, init) => {
        bodies.push(requestBody(init));
        return Promise.resolve(
          bodies.length === 1
            ? new Response('{}', { status: 400 })
            : new Response(
                JSON.stringify({
                  choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }],
                  usage: { prompt_tokens: 1, completion_tokens: 1 },
                }),
                { status: 200 },
              ),
        );
      },
    });

    await client.complete(request, new AbortController().signal);
    await client.complete(request, new AbortController().signal);
    // 首次请求探测 json_schema 失败后回退 json_object；第二次请求直接复用协商结果。
    expect(bodies.length).toBe(3);
    expect(bodies[0]?.response_format).toMatchObject({ type: 'json_schema' });
    expect(bodies[1]?.response_format).toEqual({ type: 'json_object' });
    expect(bodies[2]?.response_format).toEqual({ type: 'json_object' });
  });

  it('appends a sanitized network reason to temporary failures', async () => {
    const client = new OpenAiCompatibleModelClient({
      baseUrl: 'https://models.example.test/v1',
      apiKey: 'test-secret',
      model: 'test-model',
      fetchImplementation: () =>
        Promise.reject(
          Object.assign(new Error('connect ECONNREFUSED 172.16.2.210:4000'), {
            code: 'ECONNREFUSED',
          }),
        ),
    });
    const failure = client.complete(request, new AbortController().signal);
    await expect(failure).rejects.toMatchObject({
      category: 'temporary',
      retryable: true,
      message: 'Model provider request failed (ECONNREFUSED).',
    });
    await expect(failure).rejects.toThrow(/Model provider request failed \(ECONNREFUSED\)\./);
    const reason = await failure.catch((error: unknown) =>
      error instanceof Error ? error.message : '',
    );
    expect(reason).not.toContain('172.16.2.210');
  });

  it('counts an undelivered request as zero run cost while keeping its per-call cost unknown', async () => {
    const client = new OpenAiCompatibleModelClient({
      baseUrl: 'https://models.example.test/v1',
      apiKey: 'test-secret',
      model: 'test-model',
      fetchImplementation: () =>
        Promise.reject(
          Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8080'), {
            code: 'ECONNREFUSED',
          }),
        ),
    });
    const failure = await client
      .complete(request, new AbortController().signal)
      .catch((error: unknown) => error as ModelClientError);
    expect(failure).toBeInstanceOf(ModelClientError);
    expect(failure.usage).toMatchObject({ inputTokens: 0, outputTokens: 0 });
    // 未送达的请求没有已知成本，运行合计按 0 记录，不能再显示“未定价”。
    expect(failure.usage?.estimatedCostMicros).toBe(0);
    // 逐请求明细仍为未知，不伪造 0 成本明细。
    expect(failure.usage?.billingCalls).toHaveLength(1);
    expect(failure.usage?.billingCalls?.[0]).toMatchObject({
      totalCostMicros: null,
      pricingVersion: 'unpriced',
      statusCode: null,
      transportError: 'network',
    });
  });

  it('keeps the priced retry total when format negotiation is rejected with 400', async () => {
    let calls = 0;
    const client = new OpenAiCompatibleModelClient({
      baseUrl: 'https://models.example.test/v1',
      apiKey: 'test-secret',
      model: 'test-model',
      inputCostPerMillionUsd: 1,
      outputCostPerMillionUsd: 2,
      fetchImplementation: () => {
        calls += 1;
        return Promise.resolve(
          calls === 1
            ? new Response('{"error":{"message":"json_schema unsupported"}}', { status: 400 })
            : new Response(
                JSON.stringify({
                  choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }],
                  usage: { prompt_tokens: 1000, completion_tokens: 500 },
                }),
                { status: 200 },
              ),
        );
      },
    });
    const result = await client.complete(request, new AbortController().signal);
    // 协商 400 被供应商拒绝且未上报用量，不得把重试请求的已知成本标成未知。
    expect(result.usage.estimatedCostMicros).toBe(2000);
    expect(result.usage.billingCalls).toHaveLength(2);
    expect(result.usage.billingCalls?.[0]).toMatchObject({
      totalCostMicros: null,
      statusCode: 400,
    });
    expect(result.usage.billingCalls?.[1]).toMatchObject({ totalCostMicros: 2000 });
  });
});
