import type { ModelClient } from '@jobhunter/common/agent';
import { hasConfiguredModel, type AppConfig } from '../config/config.js';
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

/** Web、CLI 和任务宿主共用参数映射。默认缓存价交由报价目录解析，显式零价必须保留。 */
export function modelClientOptions(config: AppConfig): ConfiguredModelClientInput | null {
  const model = config.model;
  if (!model.modelName.value || !model.apiKey.value || !hasConfiguredModel(model)) return null;
  return {
    pricingDataRoot: config.bootstrap.dataRoot.value,
    provider: model.provider.value,
    baseUrl: model.baseUrl.value,
    model: model.modelName.value,
    apiKey: model.apiKey.value.reveal(),
    cacheReadPrice:
      model.cacheReadPrice.source === 'default' ? undefined : model.cacheReadPrice.value,
    cacheWritePrice:
      model.cacheWritePrice.source === 'default' ? undefined : model.cacheWritePrice.value,
    cacheWrite1hPrice:
      model.cacheWrite1hPrice.source === 'default' ? undefined : model.cacheWrite1hPrice.value,
    inputCostPerMillionUsd: model.inputCostPerMillionUsd.value ?? undefined,
    outputCostPerMillionUsd: model.outputCostPerMillionUsd.value ?? undefined,
    costCurrency: model.costCurrency.value,
  };
}

/** 配置不完整时保留应用其他能力，客户端只在直接调用或读取元数据的入口创建。 */
export function createAppModelClient(config: AppConfig): ModelClient | null {
  const options = modelClientOptions(config);
  return options ? createConfiguredModelClient(options) : null;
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
