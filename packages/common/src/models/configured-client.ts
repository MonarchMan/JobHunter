import type { ModelClient } from '@jobhunter/common/agent';
import { registerAnthropicProvider } from './anthropic-client.js';
import { registerOpenAiCompatibleProvider } from './openai-client.js';
import { ModelProviderRegistry } from './provider-registry.js';

/** 模块数据结构或契约。 */
export interface ConfiguredModelClientInput {
  readonly pricingDataRoot?: string | undefined;
  readonly provider: string;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly costCurrency?: 'USD' | 'CNY';
  readonly inputCostPerMillionUsd?: number | null | undefined;
  readonly outputCostPerMillionUsd?: number | null | undefined;
  readonly timeoutMs?: number;
  readonly cacheReadPrice?: number | null | undefined;
  readonly cacheWritePrice?: number | null | undefined;
  readonly cacheWrite1hPrice?: number | null | undefined;
}

/** 按 provider registry 解析配置并创建模型客户端。 */
export function createConfiguredModelClient(input: ConfiguredModelClientInput): ModelClient {
  const registry = new ModelProviderRegistry();
  registerOpenAiCompatibleProvider(registry);
  registerAnthropicProvider(registry);
  return registry.create(input.provider, {
    pricingDataRoot: input.pricingDataRoot,
    cacheReadPrice: input.cacheReadPrice,
    cacheWritePrice: input.cacheWritePrice,
    cacheWrite1hPrice: input.cacheWrite1hPrice,
    baseUrl: input.baseUrl,
    apiKey: input.apiKey,
    model: input.model,
    costCurrency: input.costCurrency,
    inputCostPerMillionUsd: input.inputCostPerMillionUsd,
    outputCostPerMillionUsd: input.outputCostPerMillionUsd,
    ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
  });
}
