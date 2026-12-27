import type { IndustryDirections } from '../direction-contract.js';

/** 区分策略研究与工程实现，避免单独的“量化”命中神经网络模型压缩。 */
export const quantSecuritiesDirections = {
  key: 'quant-securities',
  jobDirections: [
    {
      family: '研发',
      name: '量化开发',
      aliases: [
        '量化实现工程师',
        '量化实现实习生',
        '量化系统开发',
        '量化策略开发',
        '做市策略开发',
        'Quantitative Developer',
        'Quant Developer',
      ],
    },
    {
      family: '数据',
      name: '量化研究',
      aliases: [
        '量化策略研究',
        '量化分析岗',
        '量化分析实习生',
        '量化策略分析师',
        'Quant Researcher',
      ],
    },
    { family: '研发', name: '量化交易系统', aliases: ['量化交易工程师'] },
    { family: '研发', name: '低延迟交易开发', aliases: ['高频交易开发', '低延迟交易系统开发'] },
    { family: '数据', name: '指数研究', aliases: ['指数投资研究', '指数与量化投资分析师'] },
    { family: '数据', name: '固定收益研究', aliases: ['固收研究员', '债券研究员', '信用研究员'] },
    { family: '数据', name: '金融数据工程', aliases: ['交易后数据工程师', '金融数据开发'] },
    { family: '数据', name: '金融工程' },
    { family: '职能', name: '合规管理', aliases: ['合规助理', '合规专员', '反洗钱管理'] },
    { family: '销售', name: '投资顾问', aliases: ['证券投顾'] },
  ],
} as const satisfies IndustryDirections;
