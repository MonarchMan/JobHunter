import type { IndustryDirections } from '../direction-contract.js';

/** 金融科技方向按交付职责划分。银行、信贷等客户与业务领域本身不决定技术方向。 */
export const fintechDirections = {
  key: 'fintech',
  jobDirections: [
    { family: '数据', name: '风控策略', aliases: ['信贷风险策略', '风险策略分析'] },
    { family: '数据', name: '风险建模', aliases: ['风险模型', '风控模型', '风控建模'] },
    { family: '产品', name: '支付产品', aliases: ['支付产品经理', '支付收银产品'] },
    { family: '产品', name: '金融产品', aliases: ['券商产品经理', '监管报送产品经理'] },
    { family: '运营', name: '支付运营' },
    { family: '运营', name: '策略运营' },
  ],
} as const satisfies IndustryDirections;
