import type { ModelPriceSettings } from '../config/pricing-settings.js';
import { resolveModelPricing } from '../config/model-pricing.js';
import type { ModelBilling } from '../contracts/model-usage.js';
import { calculateBilling } from '../models/billing.js';

/** 精准回填使用与自定义报价相同的供应商、完整模型名和币种身份。 */
export interface ModelPricingScope {
  readonly provider: string;
  readonly model: string;
  readonly currency: ModelBilling['currency'];
}

/** 待回填请求保留原始用量和请求时间，不能只凭当前模型配置猜测历史条件。 */
export interface UnpricedModelRequest {
  readonly id: string;
  readonly agentRunId: string | null;
  readonly billing: ModelBilling;
}

/** 单条重算结果；仓储据此只更新价格字段并刷新所属运行合计。 */
export type ModelRepricingUpdate = UnpricedModelRequest;

/** 回填用例依赖的仓储端口，查询和条件写入由持久化适配器实现。 */
export interface ModelRequestRepricingRepository {
  listUnpriced(scope?: ModelPricingScope): UnpricedModelRequest[];
  applyRepricing(updates: readonly ModelRepricingUpdate[]): number;
}

/**
 * 为已经发生但当时缺价的请求补算账单。
 * 只选择非零用量且成本为 NULL 的记录；已有正数、免费零成本和无用量请求均不进入重算。
 */
export function backfillModelRequestPricing(
  repository: ModelRequestRepricingRepository,
  prices: Pick<ModelPriceSettings, 'read'>,
  scope?: ModelPricingScope,
): number {
  const updates: ModelRepricingUpdate[] = [];
  for (const request of repository.listUnpriced(scope)) {
    const { billing } = request;
    if (!billing.provider) continue;
    const baseUrl = URL.parse('https://' + billing.provider);
    if (!baseUrl) continue;
    const quote = resolveModelPricing({
      ...prices.read({
        provider: billing.provider,
        model: billing.model,
        currency: billing.currency,
      }),
      model: billing.model,
      baseUrl: baseUrl.href,
      requestedAt: billing.requestedAt,
      currency: billing.currency,
      inputTokens: billing.inputTokens,
      outputTokens: billing.outputTokens,
      // 账本没有保存思考模式；需要该条件的报价必须继续保持未知，不能猜测档位。
      thinking: null,
    });
    const recalculated = calculateBilling(billing, quote);
    // 条件仍不完整时保留原记录，等待后续补价；完整免费报价也允许落为已知零成本。
    if (recalculated.totalCostMicros === null) continue;
    updates.push({
      ...request,
      billing: {
        ...billing,
        ...recalculated,
        requestId: billing.requestId ?? request.id,
      },
    });
  }
  return updates.length ? repository.applyRepricing(updates) : 0;
}
