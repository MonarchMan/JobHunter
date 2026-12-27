import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ModelPriceSettings } from '../src/config/pricing-settings.js';
import { assertExamples } from '../../../scripts/test/examples.js';
import { describe, expect, it, onTestFinished } from 'vitest';
import { calculateBilling } from './fixtures/calculate-model-billing.js';
import {
  preferredModelCurrency,
  resolveModelPricing,
  deepSeekPeriod,
} from '../src/config/model-pricing.js';
import { resolveCatalogPricing } from '../src/config/pricing-catalog.js';
import {
  gatewayPricingModels,
  resolveGatewayReferencePricing,
} from '../src/config/gateway-pricing.js';
import { AnthropicModelClient, OpenAiCompatibleModelClient } from '../src/models/index.js';
import { resolveAppConfig, resolveBootstrapConfig } from '../src/config/index.js';
import { resolveLegacyDomesticPricing } from '../src/config/legacy-domestic-pricing.js';

const usage = {
  model: 'glm-4-plus',
  baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
  currency: 'CNY' as const,
  requestedAt: Date.parse('2026-11-01T12:00:00Z'),
  inputTokens: 1000,
  outputTokens: 100,
  cacheReadTokens: 600,
  cacheWriteTokens: 0,
  uncachedInputTokens: 400,
};
const request = {
  systemPrompt: 'test',
  input: {},
  outputSchemaName: 'test',
  outputJsonSchema: { type: 'object' },
  tools: [],
};

/** 自定义定价写入临时目录并在用例结束后清除。 */
function priceDirectory(): string {
  const root = mkdtempSync(join(tmpdir(), 'usage-price-'));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}
const bootstrap = resolveBootstrapConfig({ environment: {} });
/** 按真实差异输入 OpenAI 的累计数与 Anthropic 的增量数，所有响应均在内存中构造。 */
function openAIUsage(
  { model, baseUrl }: { model: string; baseUrl: string },
  tokens: Record<string, unknown>,
  options: Partial<ConstructorParameters<typeof OpenAiCompatibleModelClient>[0]> = {},
  headers: HeadersInit = {},
): OpenAiCompatibleModelClient {
  return new OpenAiCompatibleModelClient({
    model,
    baseUrl,
    apiKey: 'fake',
    ...options,
    fetchImplementation: () =>
      Promise.resolve(
        Response.json(
          {
            choices: [{ message: { content: '{}' } }],
            usage: { prompt_tokens: 1000, completion_tokens: 100, ...tokens },
          },
          { headers },
        ),
      ),
  });
}
function anthropicUsage(
  options: Omit<ConstructorParameters<typeof AnthropicModelClient>[0], 'apiKey'>,
  tokens: Record<string, unknown> = {},
): AnthropicModelClient {
  return new AnthropicModelClient({
    ...options,
    apiKey: 'fake',
    fetchImplementation: () =>
      Promise.resolve(
        Response.json({
          content: [{ type: 'text', text: '{}' }],
          usage: {
            input_tokens: 400,
            output_tokens: 100,
            cache_read_input_tokens: 600,
            cache_creation_input_tokens: 0,
            ...tokens,
          },
        }),
      ),
  });
}
async function runBilling(
  client: AnthropicModelClient | OpenAiCompatibleModelClient,
): Promise<Awaited<ReturnType<typeof client.complete>>['usage']['billing']> {
  return (await client.complete(request, new AbortController().signal)).usage.billing;
}
describe('multi-provider cache pricing', () => {
  it('matches managed price identities without model name case', () => {
    const root = priceDirectory();
    const upper = 'DeepSeek-V4.1-Flash-1214';
    const lower = upper.toLowerCase();
    const key = { provider: 'gateway.test', model: upper, currency: 'CNY' as const };
    // 旧文件按原始大小写散列；升级后仍须可读，新写入则统一使用小写身份键。
    const legacyFile = join(
      root,
      'model-pricing',
      createHash('sha256')
        .update(JSON.stringify([key.provider, key.model, key.currency]))
        .digest('hex') + '.json',
    );
    mkdirSync(dirname(legacyFile), { recursive: true });
    writeFileSync(
      legacyFile,
      JSON.stringify({ ...key, rates: { inputPrice: 7, outputPrice: 14 } }),
    );
    const settings = new ModelPriceSettings(root);
    expect(settings.read(key)).toEqual({ inputPrice: 7, outputPrice: 14 });

    settings.save({ ...key, rates: { inputPrice: 9, outputPrice: 18 } });
    expect(settings.read({ ...key, model: lower })).toEqual({
      inputPrice: 9,
      outputPrice: 18,
    });
    const config = resolveAppConfig({
      bootstrap,
      environment: { MODEL: upper, BASE_URL: 'https://gateway.test/v1' },
    });
    const rows = settings
      .list(config.model)
      .filter((row) => row.provider === key.provider && row.model.toLowerCase() === lower);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.rates).toEqual({ inputPrice: 9, outputPrice: 18 });

    settings.save({ ...key, model: lower, rates: { inputPrice: 3, outputPrice: 6 } });
    expect(settings.read(key)).toEqual({ inputPrice: 3, outputPrice: 6 });
    expect(
      settings
        .list(config.model)
        .filter((row) => row.provider === key.provider && row.model.toLowerCase() === lower),
    ).toHaveLength(1);
    settings.remove({ ...key, model: lower });
    expect(settings.read(key)).toEqual({ pricingDeleted: true });
  });

  it('lists upstream IDs and resolves exact, dated and routed gateway models', () => {
    const gateway = { baseUrl: 'https://gateway.test/v1', currency: 'USD' as const };
    for (const [model, rates] of [
      ['qwen3.7-max', [2.5, 7.5, 0.5, 3.125]],
      ['qwen3.8-max', [2, 6, 0.25, 2.5]],
      ['claude-3-5-haiku-20241022', [0.8, 4, 0.08, 1]],
    ] as const) {
      expect(gatewayPricingModels).toContain(model);
      expect(
        resolveGatewayReferencePricing({ ...gateway, model: 'router/' + model })?.prices.slice(
          0,
          4,
        ),
      ).toEqual(rates);
    }
    expect(gatewayPricingModels).not.toContain('qwen-max');
    expect(
      resolveCatalogPricing({
        ...usage,
        model: 'qwen-max',
        baseUrl: 'https://dashscope.aliyuncs.com',
      })?.prices,
    ).toEqual([2.4, 9.6, 0.48, null, null]);
    expect(
      resolveGatewayReferencePricing({ ...gateway, model: 'claude-3-5-haiku' })?.prices,
    ).toEqual(
      resolveGatewayReferencePricing({ ...gateway, model: 'claude-3-5-haiku-20241022' })?.prices,
    );
  });
  it.each(['anthropic', 'openai'] as const)(
    'fixes %s rates per request and observes later price changes',
    async (protocol) => {
      const root = priceDirectory();
      const settings = new ModelPriceSettings(root);
      const key = { provider: 'sample.test', model: 'gpt-4o', currency: 'USD' };
      const prices = (value: number): void => {
        settings.save({ ...key, rates: { inputPrice: value, outputPrice: 0 } });
      };
      prices(2);
      let changed = false;
      const config = {
        pricingDataRoot: root,
        model: key.model,
        baseUrl: 'https://sample.test',
        apiKey: 'fake',
        fetchImplementation: () => {
          if (!changed) {
            prices(7);
            changed = true;
          }
          return Promise.resolve(
            Response.json(
              protocol === 'anthropic'
                ? {
                    content: [{ type: 'text', text: '{}' }],
                    usage: { input_tokens: 10, output_tokens: 2 },
                    stop_reason: 'end_turn',
                  }
                : {
                    choices: [{ message: { content: '{}' } }],
                    usage: { prompt_tokens: 10, completion_tokens: 2 },
                  },
            ),
          );
        },
      };
      const client =
        protocol === 'anthropic'
          ? new AnthropicModelClient(config)
          : new OpenAiCompatibleModelClient(config);
      const run = async (): Promise<
        Awaited<ReturnType<typeof client.complete>>['usage']['billing']
      > => (await client.complete(request, new AbortController().signal)).usage.billing;
      const first = await run();
      expect(first?.totalCostMicros).toBe(20);
      expect((await run())?.totalCostMicros).toBe(70);
      expect(settings.read({ provider: 'other.test', model: key.model, currency: 'USD' })).toEqual(
        {},
      );
      settings.save({ ...key, rates: {} });
      expect((await run())?.totalCostMicros).toBe(45);
      settings.remove(key);
      expect(await run()).toMatchObject({
        inputTokens: 10,
        outputTokens: 2,
        totalCostMicros: null,
      });
      prices(3);
      expect((await run())?.totalCostMicros).toBe(30);
      expect(first?.totalCostMicros).toBe(20);
    },
  );
  it('reloads the matching currency price for the HTTP stream fallback', async () => {
    const root = priceDirectory();
    const settings = new ModelPriceSettings(root);
    const key = { provider: 'gateway.test', model: 'gpt-4o', currency: 'USD' };
    settings.save({ ...key, currency: 'CNY', rates: { inputPrice: 99 } });
    let attempts = 0;
    const client = new OpenAiCompatibleModelClient({
      model: key.model,
      apiKey: 'fake',
      baseUrl: 'https://gateway.test',
      pricingDataRoot: root,
      fetchImplementation: () => {
        attempts++;
        if (attempts === 1) {
          settings.save({ ...key, rates: { inputPrice: 3 } });
          return Promise.resolve(new Response('stream unsupported', { status: 400 }));
        }
        return Promise.resolve(
          Response.json({
            choices: [{ message: { content: '{}' } }],
            usage: { prompt_tokens: 10, completion_tokens: 1 },
          }),
        );
      },
    });
    const result = await client.complete(request, new AbortController().signal);
    expect(result.usage.billingCalls?.map((call) => call.totalCostMicros)).toEqual([null, 40]);
    expect(result.usage.billing?.rates).toMatchObject({ input: 3_000_000, output: 10_000_000 });
  });
  it('defaults domestic endpoints to CNY and preserves an explicit currency', () => {
    const environment = {
      MODEL: 'glm-5.3-flash',
      BASE_URL: 'https://open.bigmodel.cn/api/paas/v4',
    };
    expect(resolveAppConfig({ bootstrap, environment }).model.costCurrency).toEqual({
      value: 'CNY',
      source: 'default',
    });
    const override = resolveAppConfig({
      bootstrap,
      environment: { ...environment, MODEL_COST_CURRENCY: 'USD' },
    }).model;
    expect(override.costCurrency.value).toBe('USD');
    expect(override.inputCostPerMillionUsd.value).toBeNull();
  });

  assertExamples([true, false])(
    'reads Kimi TTL headers while missing headers stay null (%s)',
    async (hasHeaders) => {
      const client = openAIUsage(
        { model: 'kimi-k3', baseUrl: 'https://api.moonshot.cn/v1' },
        {
          prompt_tokens: 2000,
          prompt_tokens_details: { cached_tokens: 600, cache_write_tokens: 1000 },
        },
        { costCurrency: 'CNY' },
        hasHeaders
          ? { 'Msh-Usage-Cache-Write-Tokens-5m': '400', 'Msh-Usage-Cache-Write-Tokens-1h': '600' }
          : {},
      );
      expect(await runBilling(client)).toMatchObject({
        cacheWriteTokens: 1000,
        cacheWrite5mTokens: hasHeaders ? 400 : null,
        cacheWrite1hTokens: hasHeaders ? 600 : null,
        totalCostMicros: hasHeaders ? 51200 : null,
      });
    },
  );
  assertExamples([
    ['glm-4-plus', 'open.bigmodel.cn', 4000],
    ['glm-5.3-flash', 'open.bigmodel.cn', 738],
    ['kimi-k2.6', 'api.moonshot.cn', 5960],
    ['minimax-m3', 'api.minimax.cn', 1932],
  ] as const)('prices %s cache reads without counting them twice', (model, host, cost) => {
    expect(calculateBilling({ ...usage, model, baseUrl: `https://${host}` }).totalCostMicros).toBe(
      cost,
    );
  });

  it('applies the Astra long-context rate to the entire request above 272k input tokens', () => {
    const input = {
      ...usage,
      model: 'openai/gpt-6.3-astra',
      baseUrl: 'https://api.openai.com/v1',
      currency: 'USD' as const,
    };
    expect(resolveModelPricing({ ...input, inputTokens: 272_000 }).prices).toEqual([
      8,
      40,
      0.4,
      10,
      null,
    ]);
    expect(resolveModelPricing({ ...input, inputTokens: 272_001 }).prices).toEqual([
      16,
      60,
      0.8,
      20,
      null,
    ]);
    expect(resolveModelPricing({ ...input, inputTokens: null }).version).toBe('unpriced');
  });

  it('does not mix currencies, regions or subscription endpoints', () => {
    for (const change of [
      { currency: 'USD' as const },
      { baseUrl: 'https://proxy.test/coding/v1' },
      { model: 'glm-5.3', baseUrl: 'https://api.z.ai/api/paas/v4' },
      { model: 'glm-5.3', baseUrl: 'https://api.z.ai/api/coding/paas/v4' },
      { serviceTier: 'priority' },
      { model: 'unknown-model' },
    ])
      expect(calculateBilling({ ...usage, ...change }).totalCostMicros).toBeNull();
  });

  it('prefers domestic catalog rates in the gateway table and both request protocols', async () => {
    const root = priceDirectory();
    const model = 'qwen3.8-max';
    const baseUrl = 'https://gateway.test/v1';
    const config = resolveAppConfig({
      bootstrap,
      environment: { MODEL: model, BASE_URL: baseUrl },
    });
    expect(config.model.costCurrency.value).toBe('CNY');
    const rows = new ModelPriceSettings(root)
      .list(config.model)
      .filter((r) => r.provider === 'gateway.test');
    expect(rows.filter((r) => r.model === model)).toMatchObject([
      { currency: 'CNY', defaults: [12, 36, 1.5, 15, null] },
    ]);
    expect(rows.find((r) => r.model === 'qwen3-coder-480b')?.currency).toBe('USD');
    expect(rows.find((r) => r.model === 'deepseek-v4.1-flash-1214')?.currency).toBe('CNY');
    expect(rows.find((r) => r.model === 'gpt-6.3-astra')?.defaults).toEqual([8, 40, 0.4, 10, null]);
    for (const client of [
      openAIUsage({ model, baseUrl }, { prompt_tokens_details: { cached_tokens: 600 } }),
      anthropicUsage({ model, baseUrl }),
    ]) {
      expect(await runBilling(client)).toMatchObject({
        currency: 'CNY',
        totalCostMicros: 9300,
        pricingVersion: 'gateway-reference-bailian-beijing-qwen3.8-max',
      });
    }
    for (const id of [
      'router/glm-5.3',
      'k3.1-pro',
      'deepseek-v4-pro',
      'minimax-m3',
      'mimo-v2.6-pro',
      'hunyuan-hy3',
    ]) {
      expect(preferredModelCurrency(id, baseUrl)).toBe('CNY');
      expect(resolveModelPricing({ ...usage, baseUrl, model: id }).prices[0]).not.toBeNull();
    }
    expect(preferredModelCurrency(model, 'https://dashscope-intl.aliyuncs.com')).toBe('USD');
    expect(resolveModelPricing({ ...usage, model, baseUrl, currency: 'USD' }).prices[0]).toBe(2);
  });

  it('selects the entire Beijing input tier and only falls back when the model lacks a domestic quote', () => {
    const baseUrl = 'https://workspace.cn-beijing.maas.aliyuncs.com/v1';
    const input = { ...usage, model: 'qwen3.7-flash', baseUrl };
    expect(resolveModelPricing({ ...input, inputTokens: 32_000 }).prices).toEqual([
      0.2,
      0.8,
      0.04,
      0.25,
      null,
    ]);
    expect(resolveModelPricing({ ...input, inputTokens: 32_001 }).prices).toEqual([
      0.6,
      2.4,
      0.12,
      0.75,
      null,
    ]);
    expect(resolveModelPricing({ ...input, inputTokens: null }).version).toBe('unpriced');
    expect(resolveModelPricing({ ...input, inputTokens: 1_000_001 }).version).toBe('unpriced');
    expect(preferredModelCurrency('qwen3-coder-480b', baseUrl)).toBe('USD');
    expect(
      resolveModelPricing({ ...input, model: 'qwen3-coder-480b', currency: 'USD' }).prices[0],
    ).toBe(0.65);
  });

  it('uses total input to pick the MiniMax long-context tier', () => {
    const base = { ...usage, model: 'minimax-m3', baseUrl: 'https://api.minimax.cn' };
    expect(resolveCatalogPricing({ ...base, inputTokens: 512_000 })?.prices).toEqual([
      2.1, 8.4, 0.42, 0, 0,
    ]);
    expect(resolveCatalogPricing({ ...base, inputTokens: 512_001 })?.prices).toEqual([
      4.2, 16.8, 0.84, 0, 0,
    ]);
    expect(resolveCatalogPricing({ ...base, inputTokens: null })).toBeNull();
  });

  it('prices Qwen Beijing by native currency, mode and total context', () => {
    const base = {
      ...usage,
      model: 'qwen-plus',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      currency: 'CNY' as const,
    };
    expect(calculateBilling({ ...base, thinking: false }).totalCostMicros).toBe(616);
    expect(calculateBilling({ ...base, thinking: true }).totalCostMicros).toBe(1216);
    expect(calculateBilling(base).totalCostMicros).toBeNull();
    expect(
      resolveCatalogPricing({ ...base, inputTokens: 128_001, thinking: false })?.prices,
    ).toEqual([2.4, 20, 0.48, null, null]);
    expect(
      resolveCatalogPricing({ ...base, inputTokens: 256_001, thinking: true })?.prices,
    ).toEqual([4.8, 64, 0.96, null, null]);
    expect(
      resolveCatalogPricing({
        ...base,
        baseUrl: 'https://dashscope-intl.aliyuncs.com',
        thinking: false,
      }),
    ).toBeNull();
  });

  it('applies custom prices per component and honors explicit zero cache prices', () => {
    expect(calculateBilling({ ...usage, inputPrice: 1, outputPrice: 2 }).totalCostMicros).toBe(
      2100,
    );
    expect(
      calculateBilling({ ...usage, inputPrice: 1, outputPrice: 2, cacheReadPrice: 0 })
        .totalCostMicros,
    ).toBe(600);
    expect(calculateBilling({ ...usage, cacheReadPrice: 0 }).totalCostMicros).toBe(2500);
    expect(calculateBilling({ ...usage, cacheReadPrice: null }).totalCostMicros).toBeNull();
  });

  it('keeps BigModel CNY distinct from Z.ai USD and prices input/output thresholds', () => {
    const base = {
      ...usage,
      model: 'glm-4.7',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      currency: 'CNY' as const,
    };
    expect(
      resolveCatalogPricing({ ...base, inputTokens: 31_999, outputTokens: 199 })?.prices,
    ).toEqual([2, 8, 0.4, 0, 0]);
    expect(
      resolveCatalogPricing({ ...base, inputTokens: 31_999, outputTokens: 200 })?.prices,
    ).toEqual([3, 14, 0.6, 0, 0]);
    expect(resolveCatalogPricing({ ...base, inputTokens: 32_000 })?.prices).toEqual([
      4, 16, 0.8, 0, 0,
    ]);
    expect(resolveCatalogPricing({ ...base, outputTokens: null })).toBeNull();
    expect(calculateBilling({ ...base, model: 'glm-5.3-flash' }).totalCostMicros).toBe(738);
  });

  it('separates Kimi five-minute and one-hour writes and rejects conflicting durations', () => {
    const input = {
      ...usage,
      model: 'kimi-k3',
      baseUrl: 'https://api.moonshot.cn/anthropic',
      inputTokens: 2000,
      cacheWriteTokens: 1000,
      cacheWrite5mTokens: 400,
      cacheWrite1hTokens: 600,
    };
    expect(calculateBilling(input)).toMatchObject({
      inputCostMicros: 8000,
      cacheReadCostMicros: 1200,
      cacheWrite5mCostMicros: 8000,
      cacheWrite1hCostMicros: 24000,
      cacheWriteCostMicros: 32000,
      outputCostMicros: 10000,
      totalCostMicros: 51200,
    });
    expect(
      calculateBilling({ ...input, cacheWrite5mTokens: null, cacheWrite1hTokens: null }),
    ).toMatchObject({ cacheWrite5mTokens: null, cacheWrite1hTokens: null, totalCostMicros: null });
    expect(() => calculateBilling({ ...input, cacheWrite1hTokens: 900 })).toThrow();
    expect(() => calculateBilling({ ...input, cacheWrite1hTokens: 0 })).toThrow();
  });

  it('uses fresh Anthropic input without subtracting cache hits twice', async () => {
    const custom = anthropicUsage({
      baseUrl: 'https://api.anthropic.com',
      model: 'test',
      inputCostPerMillionUsd: 1,
      outputCostPerMillionUsd: 2,
      cacheReadPrice: 0.1,
      cacheWritePrice: 1.25,
    });
    expect(await runBilling(custom)).toMatchObject({
      inputTokens: 1000,
      totalCostMicros: 660,
      uncachedInputTokens: 400,
      cacheReadTokens: 600,
      cacheWriteTokens: 0,
    });
    const domestic = anthropicUsage(
      { costCurrency: 'CNY', model: 'kimi-k3', baseUrl: 'https://api.moonshot.cn/anthropic' },
      {
        cache_creation_input_tokens: 1000,
        cache_creation: { ephemeral_5m_input_tokens: 400, ephemeral_1h_input_tokens: 600 },
      },
    );
    expect(await runBilling(domestic)).toMatchObject({
      inputTokens: 2000,
      totalCostMicros: 51200,
      cacheWrite1hTokens: 600,
      uncachedInputTokens: 400,
    });
  });
  it.each([null, 0, 600])('keeps null and zero distinct for cache count %s', async (cached) => {
    for (const [target, field] of [
      [base, 'prompt_cache_hit_tokens'],
      [usage, 'cache_read_input_tokens'],
    ] as const) {
      const client = openAIUsage(target, {
        cache_creation_input_tokens: 0,
        ...(cached === null ? {} : { [field]: cached }),
        ...(cached === 0 ? { prompt_tokens_details: { cached_tokens: 600 } } : {}),
      });
      const bill = await runBilling(client);
      expect(bill?.cacheReadTokens).toBe(cached);
      if (target === usage) expect(bill?.cacheWriteTokens).toBe(0);
      else expect(bill?.uncachedInputTokens).toBe(cached === null ? null : 1000 - cached);
    }
  });
  it('rejects negative prices before provider registration', () => {
    expect(() =>
      resolveAppConfig({ bootstrap, environment: { MODEL_CACHE_READ_COST_PER_MILLION: '-1' } }),
    ).toThrow();
  });
});

const base = {
  ...usage,
  model: 'deepseek-flash',
  baseUrl: 'https://api.deepseek.com',
  requestedAt: Date.parse('2026-10-30T14:49:41Z'),
  currency: 'USD' as const,
  cacheWriteTokens: null,
};

describe('per-request cached billing', () => {
  assertExamples([
    ['2026-10-30T00:59:59Z', 'off-peak'],
    ['2026-10-30T01:00:00Z', 'peak'],
    ['2026-10-30T04:00:00Z', 'off-peak'],
    ['2026-10-30T06:00:00Z', 'peak'],
    ['2026-10-30T10:00:00Z', 'off-peak'],
    ['2026-10-31T02:00:00Z', 'off-peak'],
    ['2026-10-01T02:00:00Z', 'off-peak'],
    ['2026-09-25T02:00:00Z', 'off-peak'],
    ['2027-01-04T02:00:00Z', 'unknown'],
  ])('maps Beijing calendar at %s', (date, period) => {
    expect(deepSeekPeriod(Date.parse(date))).toBe(period);
  });
  it('separates cached input without double billing and uses official CNY rates', () => {
    expect(calculateBilling(base)).toMatchObject({
      inputCostMicros: 60,
      cacheReadCostMicros: 2,
      outputCostMicros: 60,
      totalCostMicros: 122,
      precision: 'reported',
    });
    expect(calculateBilling({ ...base, currency: 'CNY' }).totalCostMicros).toBe(812);
    expect(
      calculateBilling({ ...base, requestedAt: Date.parse('2026-10-30T02:00:00Z') })
        .totalCostMicros,
    ).toBe(244);
  });
  it('preserves missing cache fields and explicit zero separately', () => {
    expect(
      calculateBilling({ ...base, cacheReadTokens: null, uncachedInputTokens: null }),
    ).toMatchObject({
      cacheReadTokens: null,
      uncachedInputTokens: null,
      totalCostMicros: 210,
      precision: 'cache-miss-assumed',
    });
    expect(
      calculateBilling({ ...base, cacheReadTokens: 0, uncachedInputTokens: 1000 }),
    ).toMatchObject({ cacheReadTokens: 0, totalCostMicros: 210, precision: 'reported' });
  });
  it('honors explicit prices and leaves unknown calendar, provider, or usage unpriced', () => {
    expect(
      calculateBilling({ ...base, inputPrice: 1, outputPrice: 2, cacheReadPrice: 0.1 })
        .totalCostMicros,
    ).toBe(660);
    expect(calculateBilling({ ...base, baseUrl: 'https://proxy.test' })).toMatchObject({
      period: 'fixed',
      totalCostMicros: 244,
    });
    expect(
      calculateBilling({ ...base, requestedAt: Date.parse('2027-01-04T02:00:00Z') })
        .totalCostMicros,
    ).toBeNull();
    expect(
      calculateBilling({
        ...base,
        inputTokens: null,
        uncachedInputTokens: null,
        cacheReadTokens: null,
      }).totalCostMicros,
    ).toBeNull();
    expect(() => calculateBilling({ ...base, cacheReadTokens: 1001 })).toThrow();
  });
});

const legacy = {
  ...usage,
  model: 'MiniMax-M2.1',
  baseUrl: 'https://api.minimax.cn/v1',
  currency: 'USD' as const,
};

describe('legacy domestic USD reference pricing', () => {
  assertExamples(['minimax-m2', 'minimax-m2.1', 'minimax-m2.5'])(
    'uses cc-switch prices for %s',
    (model) => {
      expect(calculateBilling({ ...legacy, model })).toMatchObject({
        currency: 'USD',
        totalCostMicros: 258,
        pricingVersion: `cc-switch-4b71323-usd-reference-${model}`,
      });
    },
  );
  it('prices writes and preserves missing counts', () => {
    expect(
      calculateBilling({ ...legacy, inputTokens: 2000, cacheWriteTokens: 1000 }).totalCostMicros,
    ).toBe(633);
    expect(
      calculateBilling({
        ...legacy,
        cacheReadTokens: null,
        cacheWriteTokens: null,
        uncachedInputTokens: null,
      }),
    ).toMatchObject({
      cacheReadTokens: null,
      cacheWriteTokens: null,
      totalCostMicros: 420,
      precision: 'cache-miss-assumed',
    });
    expect(calculateBilling({ ...legacy, model: 'minimax-m2.7' }).totalCostMicros).toBe(276);
    expect(
      calculateBilling({ ...legacy, model: 'kimi-k2.5', baseUrl: 'https://api.moonshot.cn' })
        .totalCostMicros,
    ).toBe(600);
  });
  assertExamples([
    ['minimax-m3', 'https://api.minimax.cn'],
    ['kimi-k2.6', 'https://api.moonshot.cn'],
    ['kimi-k2.7-code', 'https://api.moonshot.cn'],
    ['kimi-k3.1-pro', 'https://api.moonshot.cn'],
    ['glm-4.7', 'https://open.bigmodel.cn'],
    ['qwen-plus', 'https://dashscope.aliyuncs.com'],
  ])('never replaces current domestic pricing for %s', (model, baseUrl) => {
    expect(resolveLegacyDomesticPricing(model, baseUrl)).toBeNull();
    expect(
      calculateBilling({ ...legacy, model, baseUrl, inputTokens: null, uncachedInputTokens: null })
        .pricingVersion,
    ).not.toContain('usd-reference');
    const config = resolveAppConfig({
      bootstrap,
      environment: { MODEL: model, BASE_URL: baseUrl },
    });
    expect(config.model.costCurrency.value).toBe('CNY');
  });
  it('keeps overrides, currencies, unknown models and unsupported tiers isolated', () => {
    expect(calculateBilling({ ...legacy, currency: 'CNY' }).totalCostMicros).toBeNull();
    expect(
      calculateBilling({
        ...legacy,
        currency: 'CNY',
        inputPrice: 1,
        outputPrice: 2,
        cacheReadPrice: 0.1,
      }),
    ).toMatchObject({ currency: 'CNY', totalCostMicros: 660, pricingVersion: 'configured-v2' });
    expect(calculateBilling({ ...legacy, serviceTier: 'priority' }).totalCostMicros).toBeNull();
    for (const [model, baseUrl] of [
      ['minimax-m2.9', legacy.baseUrl],
      [legacy.model, 'https://proxy.test'],
      [legacy.model, 'https://api.minimax.cn/coding/v1'],
    ]) {
      expect(resolveLegacyDomesticPricing(model ?? '', baseUrl ?? '')).toBeNull();
    }
  });
  it('carries the USD currency from configuration through adapter metadata and response', async () => {
    const config = resolveAppConfig({
      bootstrap,
      environment: { MODEL: legacy.model, BASE_URL: legacy.baseUrl },
    });
    expect(config.model.costCurrency).toEqual({ value: 'USD', source: 'default' });
    const client = openAIUsage(
      legacy,
      { prompt_tokens_details: { cached_tokens: 600 } },
      { costCurrency: config.model.costCurrency.value },
    );
    expect(client.metadata.costCurrency).toBe('USD');
    expect(await runBilling(client)).toMatchObject({ currency: 'USD', totalCostMicros: 258 });
  });
});
