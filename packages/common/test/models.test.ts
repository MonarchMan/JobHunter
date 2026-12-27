import { beforeEach, describe, expect, it, vi } from 'vitest';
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

// 工厂只验证装配，协议请求必须经过注入的模拟客户端，遗漏注入时禁止外发。
beforeEach(({ onTestFinished }) => {
  const network = vi
    .spyOn(globalThis, 'fetch')
    .mockRejectedValue(new Error('Unexpected network access'));
  onTestFinished(() => {
    const count = network.mock.calls.length;
    network.mockRestore();
    expect(count).toBe(0);
  });
});

const request = {
  systemPrompt: 'test',
  input: { value: 1 },
  outputSchemaName: 'Output',
  outputJsonSchema: { type: 'object' },
  maxOutputTokens: 10,
  tools: [],
};

const signal = new AbortController().signal;
const openAI = {
  baseUrl: 'https://models.example.test/v1/',
  apiKey: 'test-secret',
  model: 'test-model',
};
const anthropic = {
  baseUrl: 'https://anthropic.example.test',
  apiKey: 'anthropic-secret',
  model: 'claude-test',
};

/** 记录模型实际发出的协议请求，模拟返回值按请求次序选取。 */
function mockHttp(reply: (attempt: number) => Response): {
  bodies: Record<string, unknown>[];
  headers: Headers[];
  urls: string[];
  fetchImplementation: typeof fetch;
} {
  const bodies: Record<string, unknown>[] = [];
  const headers: Headers[] = [];
  const urls: string[] = [];
  return {
    bodies,
    headers,
    urls,
    fetchImplementation: (url, init) => {
      urls.push(url instanceof Request ? url.url : url.toString());
      headers.push(new Headers(init?.headers));
      if (typeof init?.body !== 'string') throw new TypeError('Expected JSON request');
      bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      return Promise.resolve(reply(bodies.length));
    },
  };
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
    expect(config.model.cacheReadPrice).toEqual({ value: 0, source: 'environment' });
    const custom = resolveAppConfig({
      bootstrap,
      environment: {
        MODEL: 'fixture',
        API_KEY: 'fake',
        MODEL_CACHE_WRITE_COST_PER_MILLION: '1.25',
      },
    });
    expect(modelClientOptions(custom)?.cacheWritePrice).toBe(1.25);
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

describe.each(['openai-compatible', 'anthropic'] as const)('%s protocol', (provider) => {
  const messages = provider === 'anthropic';
  const Client = messages ? AnthropicModelClient : OpenAiCompatibleModelClient;
  const config = messages ? anthropic : openAI;
  /** 同一个 JSON 输出使用供应商各自的消息和用量格式。 */
  function success(input = 3, output = 2): Response {
    return Response.json(
      messages
        ? {
            content: [{ type: 'text', text: '{"ok":true}' }],
            stop_reason: 'end_turn',
            usage: { input_tokens: input, output_tokens: output },
          }
        : {
            choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }],
            usage: { prompt_tokens: input, completion_tokens: output },
          },
    );
  }

  it('sends authenticated structured output without exposing credentials', async () => {
    const http = mockHttp(() => success());
    expect(createConfiguredModelClient({ ...config, provider }).metadata.provider).toBe(provider);
    const client = new Client({ ...config, fetchImplementation: http.fetchImplementation });
    expect(JSON.stringify(client.metadata)).not.toContain(config.apiKey);
    await expect(client.complete(request, signal)).resolves.toMatchObject({
      kind: 'output',
      output: { ok: true },
      usage: { inputTokens: 3, outputTokens: 2, estimatedCostMicros: null },
    });
    if (messages) {
      expect(http.urls).toEqual(['https://anthropic.example.test/v1/messages']);
      expect(http.headers[0]?.get('x-api-key')).toBe(config.apiKey);
      expect(http.headers[0]?.get('anthropic-version')).toBe('2023-06-01');
      expect(http.bodies[0]).toMatchObject({
        model: config.model,
        system: 'test',
        output_config: { format: { type: 'json_schema', schema: request.outputJsonSchema } },
      });
    } else {
      expect(http.urls).toEqual(['https://models.example.test/v1/chat/completions']);
      expect(http.headers[0]?.get('authorization')).toBe('Bearer test-secret');
    }
  });

  it('keeps the output contract and ordered tool and repair messages', async () => {
    const http = mockHttp(() => success());
    const client = new Client({ ...config, fetchImplementation: http.fetchImplementation });
    const tools = [
      { key: 'search', description: 'Search by term', inputJsonSchema: { type: 'object' } },
    ];
    const a = { callId: 'a', toolKey: 'search', input: { q: 'first' }, output: 1 };
    const b = { callId: 'b', toolKey: 'search', input: { q: 'second' }, output: 2 };
    const c = { callId: 'c', toolKey: 'search', input: { q: 'followup' }, output: 3 };
    await client.complete(
      { ...request, tools, toolRounds: [{ text: 'Compare', results: [a, b] }, { results: [c] }] },
      signal,
    );
    const input = { value: 2 };
    const repair = { invalidOutput: 'invalid', validationSummary: 'Expected an object.' };
    await client.complete({ ...request, input, repair }, signal);
    const outputContract = {
      name: request.outputSchemaName,
      jsonSchema: request.outputJsonSchema,
      ...(messages
        ? { instruction: 'Return only the JSON value that satisfies this schema.' }
        : {}),
    };
    const prefix = (value: object): object => ({
      role: 'user',
      content: JSON.stringify({ outputContract, ...value }),
    });
    const call = (item: typeof a): object =>
      messages
        ? { type: 'tool_use', id: item.callId, name: 'search', input: item.input }
        : {
            type: 'function',
            id: item.callId,
            function: { name: 'search', arguments: JSON.stringify(item.input) },
          };
    const result = (id: string, content: string): object =>
      messages
        ? { type: 'tool_result', tool_use_id: id, content }
        : { role: 'tool', tool_call_id: id, content };
    expect(http.bodies[0]?.messages).toEqual(
      messages
        ? [
            prefix({ input: request.input }),
            { role: 'assistant', content: [{ type: 'text', text: 'Compare' }, call(a), call(b)] },
            { role: 'user', content: [result('a', '1'), result('b', '2')] },
            { role: 'assistant', content: [call(c)] },
            { role: 'user', content: [result('c', '3')] },
          ]
        : [
            expect.objectContaining({ role: 'system' }),
            prefix({ input: request.input }),
            { role: 'assistant', content: 'Compare', tool_calls: [call(a), call(b)] },
            result('a', '1'),
            result('b', '2'),
            { role: 'assistant', content: null, tool_calls: [call(c)] },
            result('c', '3'),
          ],
    );
    expect(http.bodies[1]?.messages).toContainEqual(prefix({ input, repair }));
  });

  it('negotiates once and preserves known retry cost', async () => {
    const http = mockHttp((n) =>
      n === 1
        ? Response.json({ error: { message: 'json_schema unsupported' } }, { status: 400 })
        : success(1000, 500),
    );
    const client = new Client({
      ...config,
      fetchImplementation: http.fetchImplementation,
      inputCostPerMillionUsd: 1,
      outputCostPerMillionUsd: 2,
    });
    const first = await client.complete(request, signal);
    await client.complete(request, signal);
    expect(first).toMatchObject({ kind: 'output', output: { ok: true } });
    if (messages)
      expect(http.bodies.map((body) => 'output_config' in body)).toEqual([true, false, false]);
    else {
      expect(http.bodies.map((body) => body.response_format)).toMatchObject([
        { type: 'json_schema' },
        { type: 'json_object' },
        { type: 'json_object' },
      ]);
      expect(first.usage).toMatchObject({
        estimatedCostMicros: 2000,
        billingCalls: [{ totalCostMicros: null, statusCode: 400 }, { totalCostMicros: 2000 }],
      });
    }
  });
});

it('passes exact Anthropic tool schema through a gateway and maps tool calls', async () => {
  const inputJsonSchema = {
    type: 'object',
    properties: { id: { type: 'integer' } },
    required: ['id'],
    additionalProperties: false,
  };
  const http = mockHttp(() =>
    Response.json({
      content: [{ type: 'tool_use', id: 'tool-1', name: 'lookup', input: { id: 7 } }],
      stop_reason: 'tool_use',
      usage: { input_tokens: 4, output_tokens: 1 },
    }),
  );
  const client = new AnthropicModelClient({
    ...anthropic,
    baseUrl: 'https://gateway.example.test/anthropic/',
    fetchImplementation: http.fetchImplementation,
  });
  await expect(
    client.complete(
      { ...request, tools: [{ key: 'lookup', description: 'Look up data', inputJsonSchema }] },
      signal,
    ),
  ).resolves.toMatchObject({
    kind: 'tool_calls',
    calls: [{ id: 'tool-1', toolKey: 'lookup', input: { id: 7 } }],
  });
  expect(http.urls).toEqual(['https://gateway.example.test/anthropic/v1/messages']);
  expect(http.bodies[0]?.tools).toEqual([
    { name: 'lookup', description: 'Look up data', input_schema: inputJsonSchema },
  ]);
});

it('does not retry an Anthropic refusal', async () => {
  const http = mockHttp(() =>
    Response.json({
      content: [{ type: 'text', text: 'refused' }],
      stop_reason: 'refusal',
      usage: { input_tokens: 1, output_tokens: 1 },
    }),
  );
  await expect(
    new AnthropicModelClient({
      ...anthropic,
      fetchImplementation: http.fetchImplementation,
    }).complete(request, signal),
  ).rejects.toMatchObject({ category: 'content_rejected', retryable: false });
});

describe('OpenAI-compatible model client', () => {
  it.each(['```json\n{"ok":true}\n```', 'plain text', ''])(
    'disables DeepSeek reasoning and keeps non-JSON available for repair: %j',
    async (content) => {
      const http = mockHttp(() =>
        Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] }),
      );
      const client = new OpenAiCompatibleModelClient({
        ...openAI,
        baseUrl: 'https://api.deepseek.com',
        model: 'deepseek-v4-flash',
        fetchImplementation: http.fetchImplementation,
      });
      const result = await client.complete(request, signal);
      expect(http.bodies[0]).toMatchObject({
        thinking: { type: 'disabled' },
        response_format: { type: 'json_object' },
      });
      expect(result).toMatchObject(
        content.startsWith('`')
          ? { kind: 'output', output: { ok: true } }
          : {
              kind: 'unparsed_output',
              text: content,
              usage: { inputTokens: 0, outputTokens: 0, estimatedCostMicros: null },
            },
      );
    },
  );

  it('appends a sanitized network reason to temporary failures', async () => {
    const client = new OpenAiCompatibleModelClient({
      ...openAI,
      fetchImplementation: () =>
        Promise.reject(
          Object.assign(new Error('connect ECONNREFUSED 172.16.2.210:4000'), {
            code: 'ECONNREFUSED',
          }),
        ),
    });
    const failure: unknown = await client
      .complete(request, signal)
      .catch((error: unknown) => error);
    if (!(failure instanceof ModelClientError))
      throw new Error('Expected classified transport failure.');
    expect(failure).toMatchObject({
      category: 'temporary',
      retryable: true,
      message: 'Model provider request failed (ECONNREFUSED).',
    });
    expect(failure.message).not.toContain('172.16.2.210');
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
});
