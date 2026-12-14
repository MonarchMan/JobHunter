import type { ModelBilling } from '../contracts/model-usage.js';

/** 按报告指定汇率换算微单位金额，保留显示精度且不重新定价。 */
export function convertUsageCost(
  amount: number,
  source: ModelBilling['currency'],
  target: ModelBilling['currency'],
  usdToCnyRate: number,
): number {
  return source === target
    ? amount
    : target === 'CNY'
      ? amount * usdToCnyRate
      : amount / usdToCnyRate;
}
