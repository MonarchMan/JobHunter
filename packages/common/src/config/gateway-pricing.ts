import {
  isDomesticModelApi,
  isSubscriptionEndpoint,
  normalizeModelPricingId,
  type TokenPrices,
} from './pricing-catalog.js';

import { ccSwitchModels, ccSwitchPrices, ccSwitchRevision } from './cc-switch-pricing.js';

// 历史供应商报价。Qwen 使用既有美元参考基准和百炼隐式缓存折扣，显式缓存未知。
const supplementalReferencePrices: Readonly<Record<string, TokenPrices>> = {
  'glm-4-plus': [5 / 7, 5 / 7, null, null, null],
  'glm-4-flash': [0.1 / 7, 0.1 / 7, null, null, null],
  'moonshot-v1-8k': [12 / 7, 12 / 7, null, null, null],
  'moonshot-v1-32k': [24 / 7, 24 / 7, null, null, null],
  'moonshot-v1-128k': [60 / 7, 60 / 7, null, null, null],
  'claude-3-7-sonnet': [3, 15, 0.3, 3.75, 6],
  'deepseek-r1': [0.55, 2.19, 0.14, 0, 0],
  'qwen-plus': [0.8 / 7, 2 / 7, 0.16 / 7, null, null],
  'qwen-turbo': [0.3 / 7, 0.6 / 7, 0.06 / 7, null, null],
  'qwen-max': [2.4 / 7, 9.6 / 7, 0.48 / 7, null, null],
};

/** 为兼容网关的标准美元计费提供参考报价，未公开的缓存分项保持未知。 */
export const gatewayPricingModels = ccSwitchModels;

export function resolveGatewayReferencePricing(input: {
  model: string;
  baseUrl: string;
  currency: 'USD' | 'CNY';
  inputTokens?: number | null;
  serviceTier?: string | null | undefined;
}): { prices: TokenPrices; version: string } | null {
  if (input.currency !== 'USD') return null;
  // 小米同时公布美元价；腾讯网关也可由使用方显式指定美元参考价。
  const url = new URL(input.baseUrl);
  if (
    isDomesticModelApi(input.baseUrl, input.model) &&
    !['api.xiaomimimo.com', 'tokenhub.tencentmaas.com'].includes(url.hostname)
  )
    return null;
  if (input.serviceTier && !['default', 'standard'].includes(input.serviceTier)) return null;
  if (isSubscriptionEndpoint(url)) return null;
  const model = normalizeModelPricingId(input.model);
  // Astra 的长上下文价覆盖整次请求，缓存写入按标准 30 分钟计。
  if (model === 'gpt-6.3-astra') {
    if (input.inputTokens == null) return null;
    if (input.inputTokens > 272_000)
      return { prices: [16, 60, 0.8, 20, null], version: 'openai-gpt-6.3-astra-long' };
  }
  const ccSwitch = ccSwitchPrices(input.model);
  if (ccSwitch)
    return { prices: ccSwitch, version: `gateway-reference-cc-switch-${ccSwitchRevision}` };
  const supplemental = Object.hasOwn(supplementalReferencePrices, model)
    ? supplementalReferencePrices[model]
    : undefined;
  if (supplemental) return { prices: supplemental, version: 'gateway-reference-provider-2026-11' };
  return null;
}
