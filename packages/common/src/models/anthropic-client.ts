import type { ModelBilling } from '../contracts/model-usage.js';
import { calculateBilling } from './billing.js';
import type { RequestPriceOverrides } from '../config/pricing-settings.js';
import { preferredModelCurrency, resolveModelPricing } from '../config/model-pricing.js';
import { ModelRequestTrace } from './request-trace.js';
import { cacheCreationSchema, cacheWriteTotal, optionalTokenCount } from './cache-usage.js';
import {
  ModelClientError,
  type ModelClient,
  type ModelRequest,
  type ModelRequestObserver,
  ModelRequestPersistenceError,
  type ModelResponse,
  type ModelUsage,
} from '@jobhunter/common/agent';
import { networkReason } from './network-error.js';
import { z } from 'zod';

const configSchema = z
  .object({
    baseUrl: z
      .string()
      .trim()
      .min(1)
      .refine((value) => {
        try {
          return ['http:', 'https:'].includes(new URL(value).protocol);
        } catch {
          return false;
        }
      }, 'Base URL must be an HTTP(S) URL.'),
    apiKey: z.string().trim().min(1),
    model: z.string().trim().min(1),
    pricingDataRoot: z.string().optional(),
    costCurrency: z.enum(['USD', 'CNY']).optional(),
    timeoutMs: z
      .number()
      .int()
      .min(1_000)
      .max(10 * 60_000)
      .default(180_000),
    cacheReadPrice: z.number().nonnegative().nullable().optional(),
    cacheWritePrice: z.number().nonnegative().nullable().optional(),
    cacheWrite1hPrice: z.number().nonnegative().nullable().optional(),
    inputCostPerMillionUsd: z.number().nonnegative().nullable().optional(),
    outputCostPerMillionUsd: z.number().nonnegative().nullable().optional(),
  })
  .strict()
  .transform((config) => ({
    ...config,
    costCurrency: config.costCurrency ?? preferredModelCurrency(config.model, config.baseUrl),
  }));

const responseSchema = z.object({
  content: z.array(z.looseObject({ type: z.string() })),
  stop_reason: z.string().nullable().optional(),
  usage: z
    .object({
      input_tokens: z.number().int().nonnegative().optional(),
      output_tokens: z.number().int().nonnegative().optional(),
      cache_creation_input_tokens: optionalTokenCount,
      cache_read_input_tokens: optionalTokenCount,
      cache_creation: cacheCreationSchema,
      service_tier: z.string().nullable().optional(),
    })
    .optional(),
});

const textBlockSchema = z.object({ type: z.literal('text'), text: z.string() });
const toolUseBlockSchema = z.object({
  type: z.literal('tool_use'),
  id: z.string().min(1),
  name: z.string().min(1),
  input: z.unknown(),
});

/** 模块数据结构或契约。 */
export interface AnthropicClientConfig {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly pricingDataRoot?: string | undefined;
  readonly costCurrency?: 'USD' | 'CNY';
  readonly timeoutMs?: number;
  readonly inputCostPerMillionUsd?: number | null | undefined;
  readonly outputCostPerMillionUsd?: number | null | undefined;
  readonly fetchImplementation?: typeof fetch;
  readonly cacheReadPrice?: number | null | undefined;
  readonly cacheWritePrice?: number | null | undefined;
  readonly cacheWrite1hPrice?: number | null | undefined;
}

/** 将基础地址规范化为 Anthropic messages 端点。 */
function endpoint(baseUrl: string): string {
  const url = new URL(baseUrl);
  const path = url.pathname.replace(/\/+$/u, '');
  if (path.endsWith('/messages')) return url.toString();
  url.pathname = path.endsWith('/v1')
    ? `${path}/messages`
    : `${path}/v1/messages`.replace(/^\/+/u, '/');
  return url.toString();
}

/** 将 Anthropic usage 字段转换为统一模型用量。 */
function usage(value: z.infer<typeof responseSchema>['usage']): ModelUsage {
  return {
    inputTokens:
      (value?.input_tokens ?? 0) +
      (cacheWriteTotal(value?.cache_creation_input_tokens, value?.cache_creation) ?? 0) +
      (value?.cache_read_input_tokens ?? 0),
    outputTokens: value?.output_tokens ?? 0,
    estimatedCostMicros: null,
  };
}

/** 执行模块的解析、转换、评分或调用辅助逻辑。 */
async function responseError(response: Response): Promise<ModelClientError> {
  const status = response.status;
  if (status === 401 || status === 403)
    return new ModelClientError('invalid_auth', 'Model provider rejected authentication.');
  if (status === 429)
    return new ModelClientError('rate_limited', 'Model provider rate limited the request.', true);
  if (status >= 500)
    return new ModelClientError('temporary', 'Model provider is temporarily unavailable.', true);
  let detail = '';
  try {
    const body = z
      .object({ error: z.object({ type: z.string().optional() }) })
      .safeParse(await response.json());
    if (body.success) {
      const safeType = body.data.error.type?.replaceAll(/[^a-zA-Z0-9_.-]/g, '') ?? '';
      detail = safeType ? `; type=${safeType}` : '';
    }
  } catch {
    // Upstream error bodies are optional and never included verbatim.
  }
  return new ModelClientError(
    'invalid_request',
    `Model provider rejected the request (${String(status)}${detail}).`,
  );
}

/** Anthropic Messages adapter. Provider DTOs stay inside this boundary. */
/** 调用 Anthropic Messages API 并校验文本/工具响应。 */
export class AnthropicModelClient implements ModelClient {
  readonly #config: z.infer<typeof configSchema>;
  readonly #fetch: typeof fetch;
  /** 已协商成功的结构化输出模式；首次 400 探测后整个客户端生命周期直接复用。 */
  #negotiatedStructured: boolean | null = null;

  public readonly metadata: ModelClient['metadata'];

  /** 执行模块组件对外暴露的操作。 */
  public constructor(input: AnthropicClientConfig) {
    this.#config = configSchema.parse({
      pricingDataRoot: input.pricingDataRoot,
      cacheReadPrice: input.cacheReadPrice,
      cacheWritePrice: input.cacheWritePrice,
      cacheWrite1hPrice: input.cacheWrite1hPrice,
      baseUrl: input.baseUrl,
      apiKey: input.apiKey,
      model: input.model,
      costCurrency: input.costCurrency,
      ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
      inputCostPerMillionUsd: input.inputCostPerMillionUsd,
      outputCostPerMillionUsd: input.outputCostPerMillionUsd,
    });
    this.#fetch = input.fetchImplementation ?? fetch;
    this.metadata = {
      provider: 'anthropic',
      model: this.#config.model,
      config: { baseUrl: this.#config.baseUrl, timeoutMs: this.#config.timeoutMs },
      costCurrency: this.#config.costCurrency,
      pricingVersion:
        this.#config.inputCostPerMillionUsd == null || this.#config.outputCostPerMillionUsd == null
          ? 'unpriced'
          : 'configured',
    };
  }

  /** 发送一次 Anthropic 模型请求并返回统一响应。 */
  public async complete(
    request: ModelRequest,
    signal: AbortSignal,
    observer?: ModelRequestObserver,
  ): Promise<ModelResponse> {
    const trace = new ModelRequestTrace(this.#config, Date.now, observer);
    try {
      return await this.#complete(request, signal, trace);
    } catch (error) {
      return trace.failure(error);
    }
  }

  /** 正常响应与中断快照共用协议归一化和计价，缺失分项保持未知。 */
  #billing(value: unknown, requestedAt: number, overrides: RequestPriceOverrides): ModelBilling {
    // Anthropic 输入为未缓存部分，归一化总量后按互斥分量计价。
    const raw = responseSchema.shape.usage.parse(value);
    const totals = usage(raw);
    const billingInput = {
      model: this.#config.model,
      baseUrl: this.#config.baseUrl,
      requestedAt,
      currency: this.#config.costCurrency,
      inputTokens: raw?.input_tokens === undefined ? null : totals.inputTokens,
      outputTokens: raw?.output_tokens ?? null,
      cacheReadTokens: raw?.cache_read_input_tokens ?? null,
      cacheWriteTokens: cacheWriteTotal(raw?.cache_creation_input_tokens, raw?.cache_creation),
      cacheWrite5mTokens: raw?.cache_creation?.ephemeral_5m_input_tokens ?? null,
      cacheWrite1hTokens: raw?.cache_creation?.ephemeral_1h_input_tokens ?? null,
      serviceTier: raw?.service_tier,
      uncachedInputTokens: raw?.input_tokens ?? null,
    };
    const quote = resolveModelPricing({
      ...billingInput,
      inputPrice: this.#config.inputCostPerMillionUsd,
      outputPrice: this.#config.outputCostPerMillionUsd,
      cacheReadPrice: this.#config.cacheReadPrice,
      cacheWritePrice: this.#config.cacheWritePrice,
      cacheWrite1hPrice: this.#config.cacheWrite1hPrice,
      ...overrides,
    });
    return calculateBilling(billingInput, quote);
  }

  /** 保留 Messages 业务解析，统一观测流式内容与失败协商。 */
  async #complete(
    request: ModelRequest,
    signal: AbortSignal,
    trace: ModelRequestTrace,
  ): Promise<ModelResponse> {
    const timeout = AbortSignal.timeout(this.#config.timeoutMs);
    const combined = AbortSignal.any([signal, timeout]);
    const baseBody = {
      model: this.#config.model,
      // Anthropic 协议要求 max_tokens；未设置应用层上限时使用协议可接受的宽松值。
      max_tokens: request.maxOutputTokens ?? 128_000,
      system: request.systemPrompt,
      messages: [
        {
          role: 'user',
          content: JSON.stringify({
            outputContract: {
              name: request.outputSchemaName,
              jsonSchema: request.outputJsonSchema,
              instruction: 'Return only the JSON value that satisfies this schema.',
            },
            input: request.input,
            ...(request.repair ? { repair: request.repair } : {}),
          }),
        },
        ...(request.toolRounds ?? []).flatMap(({ text, results }) => [
          {
            role: 'assistant',
            content: [
              ...(text ? [{ type: 'text', text }] : []),
              ...results.map(({ callId, toolKey, input }) => ({
                type: 'tool_use',
                id: callId,
                name: toolKey,
                input,
              })),
            ],
          },
          {
            role: 'user',
            content: results.map(({ callId, output }) => ({
              type: 'tool_result',
              tool_use_id: callId,
              content: JSON.stringify(output ?? null),
            })),
          },
        ]),
      ],
      ...(request.tools.length === 0
        ? {}
        : {
            tools: request.tools.map((tool) => ({
              name: tool.key,
              description: tool.description,
              input_schema: tool.inputJsonSchema,
            })),
          }),
    };
    const dispatch = (structured: boolean): Promise<Response> =>
      trace.fetch(
        this.#fetch,
        endpoint(this.#config.baseUrl),
        {
          method: 'POST',
          headers: {
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json',
            'x-api-key': this.#config.apiKey,
          },
          body: JSON.stringify({
            ...baseBody,
            ...(structured
              ? {
                  output_config: {
                    format: { type: 'json_schema', schema: request.outputJsonSchema },
                  },
                }
              : {}),
          }),
          signal: combined,
        },
        'anthropic',
        (value, context) => this.#billing(value, context.requestedAt, trace.priceOverrides),
        request.onText,
      );
    try {
      // 1、协商成功的模式直接复用；仅在未协商时先尝试结构化输出并在 400 时回退纯提示。
      let structured = this.#negotiatedStructured ?? true;
      let response = await dispatch(structured);
      if (response.status === 400 && structured && this.#negotiatedStructured === null) {
        trace.noteFailure('接口返回 HTTP 400，正在移除结构化输出参数后重试。');
        structured = false;
        response = await dispatch(structured);
      }
      if (response.ok && this.#negotiatedStructured === null)
        this.#negotiatedStructured = structured;
      if (!response.ok) throw await responseError(response);
      const parsed = responseSchema.parse(await response.json());

      const calls = parsed.content.flatMap((block) => {
        const call = toolUseBlockSchema.safeParse(block);
        return call.success
          ? [{ id: call.data.id, toolKey: call.data.name, input: call.data.input }]
          : [];
      });
      const billing = this.#billing(parsed.usage, trace.requestedAt, trace.priceOverrides);
      const responseUsage = trace.usage(billing);
      if (parsed.stop_reason === 'refusal')
        throw new ModelClientError('content_rejected', 'Model provider rejected the content.');
      const content = parsed.content
        .flatMap((block) => {
          const text = textBlockSchema.safeParse(block);
          return text.success ? [text.data.text] : [];
        })
        .join('');
      if (calls.length > 0) {
        return {
          kind: 'tool_calls',
          calls,
          ...(content ? { text: content } : {}),
          usage: responseUsage,
        };
      }
      if (parsed.stop_reason === 'tool_use')
        throw new ModelClientError(
          'invalid_output',
          'Model response contained no valid tool call.',
        );
      // 2、HTTP 成功但终止正文无法解析时，保留原请求用量并交给 Runner 统一记录与纠正。
      try {
        return { kind: 'output', output: JSON.parse(content) as unknown, usage: responseUsage };
      } catch {
        return { kind: 'unparsed_output', text: content, usage: responseUsage };
      }
    } catch (error) {
      if (error instanceof ModelClientError) throw error;
      if (error instanceof ModelRequestPersistenceError) throw error;
      if (combined.aborted) {
        // 调用方也可以设置更短的超时，不能把到期记成用户主动取消。
        if (
          signal.aborted &&
          !(signal.reason instanceof DOMException && signal.reason.name === 'TimeoutError')
        )
          throw new ModelClientError('cancelled', 'Model request was cancelled.', false, {
            cause: error,
          });
        throw new ModelClientError('timeout', 'Model request timed out.', true, { cause: error });
      }
      if (error instanceof z.ZodError)
        throw new ModelClientError(
          'invalid_output',
          'Model provider returned an invalid response.',
          false,
          { cause: error },
        );
      const reason = networkReason(error);
      throw new ModelClientError(
        'temporary',
        `Model provider request failed${reason ? ` (${reason})` : ''}.`,
        true,
        { cause: error },
      );
    }
  }
}

/** 将 Anthropic 客户端注册到模型提供方注册表。 */
export function registerAnthropicProvider(registry: {
  register(
    provider: string,
    factory: (config: Readonly<Record<string, unknown>>) => ModelClient,
  ): void;
}): void {
  registry.register('anthropic', (value) => new AnthropicModelClient(configSchema.parse(value)));
}
