import type { TokenPrices } from './pricing-catalog.js';

// 百炼北京地域同步文本推理（元/百万 Token）。缓存读取按本项目请求使用的隐式缓存计。
// https://help.aliyun.com/zh/model-studio/model-pricing
// https://help.aliyun.com/zh/model-studio/context-cache
const fixed: Readonly<Record<string, TokenPrices>> = {
  'qwen4-max': [10, 30, 0.5, 12.5, 20],
  'qwen3.8-max': [12, 36, 1.5, 15, null],
  'qwen3.8-flash': [0.8, 2.7, 0.1, 1.25, null],
  'qwen3.8-2.4t-a95b': [12, 36, 1.5, 15, null],
  'qwen3.8-27b': [3, 12, 0.6, 3.75, null],
  'qwen3.8-omni-flash': [0.8, 2.7, 0.1, null, null],
  'qwen3.7-max': [12, 36, 2.4, 15, null],
  'qwen3.6-27b': [3, 18, null, null, null],
};

/** 阶梯上限包含端点，同一次请求的全部 Token 使用同一档单价。 */
const tiers: Readonly<Record<string, readonly (readonly [number, TokenPrices])[]>> = {
  'qwen3.7-plus': [
    [256_000, [2, 8, 0.4, 2.5, null]],
    [1_000_000, [6, 24, 1.2, 7.5, null]],
  ],
  'qwen3.7-flash': [
    [32_000, [0.2, 0.8, 0.04, 0.25, null]],
    [256_000, [0.6, 2.4, 0.12, 0.75, null]],
    [1_000_000, [1.2, 4.8, 0.24, 1.5, null]],
  ],
  'qwen3.6-plus': [
    [256_000, [2, 12, null, 2.5, null]],
    [1_000_000, [8, 48, null, 10, null]],
  ],
  'qwen3.6-flash': [
    [256_000, [1.2, 7.2, null, 1.5, null]],
    [1_000_000, [4.8, 28.8, null, 6, null]],
  ],
  'qwen3.5-plus': [
    [128_000, [0.8, 4.8, null, 1, null]],
    [256_000, [2, 12, null, 2.5, null]],
    [1_000_000, [4, 24, null, 5, null]],
  ],
  'qwen3-coder-flash': [
    [32_000, [1, 4, 0.2, 1.25, null]],
    [128_000, [1.5, 6, 0.3, 1.875, null]],
    [256_000, [2.5, 10, 0.5, 3.125, null]],
    [1_000_000, [5, 25, 1, 6.25, null]],
  ],
};

export const qwenBeijingModels = [...Object.keys(fixed), ...Object.keys(tiers)];

/** 无法确定阶梯时保留未知报价，方便账本区分缺少用量和免费。 */
export function resolveQwenBeijingPricing(
  model: string,
  inputTokens: number | null,
): { prices: TokenPrices; version: string } | null {
  if (Object.hasOwn(fixed, model)) {
    const prices = fixed[model];
    if (prices) return { prices, version: `bailian-beijing-${model}` };
  }
  if (inputTokens === null || !Object.hasOwn(tiers, model)) return null;
  const tier = tiers[model]?.find(([limit]) => inputTokens <= limit);
  return tier ? { prices: tier[1], version: `bailian-beijing-${model}-${String(tier[0])}` } : null;
}
