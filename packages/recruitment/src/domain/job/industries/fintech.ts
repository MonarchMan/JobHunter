import type { IndustryDirections } from '../direction-contract.js';

/** 金融科技方向按交付职责划分。银行、信贷等客户与业务领域本身不决定技术方向。 */
export const fintechDirections = {
  key: 'fintech',
  jobDirections: [
    {
      family: '数据',
      name: '风控策略',
      aliases: ['信贷风险策略', '风险策略分析', '反欺诈策略分析', '支付风控策略'],
    },
    { family: '数据', name: '风险建模', aliases: ['风险模型', '风控模型', '风控建模'] },
    {
      family: '研发',
      name: '金融智能体研发',
      aliases: ['金融智能体研究', '金融智能体开发', '投研智能体研发'],
    },
    { family: '产品', name: '支付产品', aliases: ['支付产品经理', '支付收银产品'] },
    {
      family: '产品',
      name: '金融产品',
      aliases: ['券商产品经理', '监管报送产品经理', '金融产品经理', '产品实习生（行情）'],
    },
    {
      family: '研发',
      name: '行情系统开发',
      aliases: [
        '行情系统研发',
        '行情开发工程师',
        'Mobile Engineer (Market Data)',
        'Client Software Engineer (Market Data)',
      ],
    },
    {
      family: '研发',
      name: '支付系统开发',
      aliases: ['支付系统研发', '支付清算开发', '清结算系统开发', '支付网关研发'],
    },
    { family: '运营', name: '清结算运营', aliases: ['支付清算运营', '清算运营岗', '证券清算岗'] },
    { family: '运营', name: '财富管理运营' },
    { family: '运营', name: '支付运营' },
    { family: '运营', name: '策略运营' },
  ],
} as const satisfies IndustryDirections;
