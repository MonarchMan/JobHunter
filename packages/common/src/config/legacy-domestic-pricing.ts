import {
  domesticPricingModels,
  domesticModelId,
  isSubscriptionEndpoint,
  pricingHost,
  type TokenPrices,
} from './pricing-catalog.js';

import { ccSwitchModels, ccSwitchPrices, ccSwitchRevision } from './cc-switch-pricing.js';

// 国内官网未列价的旧型号沿用美元参考目录。
const vendorFamilies: Readonly<Record<string, RegExp>> = {
  'dashscope.aliyuncs.com': /^(?:qwen|qwq-)/u,
  'open.bigmodel.cn': /^glm-/u,
  'api.deepseek.com': /^deepseek-/u,
  'api.minimaxi.com': /^minimax-/u,
  'api.minimax.cn': /^minimax-/u,
  'api.moonshot.cn': /^kimi-/u,
  'api.kimi.com': /^kimi-/u,
  'api.xiaomimimo.com': /^mimo-/u,
};

/** 管理页展示旧型号的美元基准价。 */
export const legacyPricingModels: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries(vendorFamilies).map(([host, family]) => [
    host,
    ccSwitchModels.filter(
      (id) => family.test(id) && !domesticPricingModels[host]?.includes(domesticModelId(id)),
    ),
  ]),
);

export function resolveLegacyDomesticPricing(
  model: string,
  baseUrl: string,
): {
  prices: TokenPrices;
  version: string;
} | null {
  const url = new URL(baseUrl);
  if (isSubscriptionEndpoint(url)) return null;
  const id = domesticModelId(model);
  const host = pricingHost(url);
  const models = Object.hasOwn(legacyPricingModels, host) ? legacyPricingModels[host] : undefined;
  const prices = models?.includes(id) ? ccSwitchPrices(id) : undefined;
  return prices ? { prices, version: `cc-switch-${ccSwitchRevision}-usd-reference-${id}` } : null;
}
