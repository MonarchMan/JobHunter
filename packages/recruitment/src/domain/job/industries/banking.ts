import type { IndustryDirections } from '../direction-contract.js';

/** 支行柜面、客户服务与风险管理依据具体职称区分。 */
export const bankingDirections = {
  key: 'banking',
  jobDirections: [
    { family: '运营', name: '柜面服务', aliases: ['综合柜员', '银行柜员', '分行柜员'] },
    { family: '销售', name: '财富管理顾问', aliases: ['理财经理', '理财顾问'] },
    { family: '销售', name: '对公客户经理', aliases: ['公司客户经理', '公司业务客户经理'] },
    { family: '销售', name: '零售客户经理', aliases: ['小微客户经理', '微贷客户经理'] },
    { family: '职能', name: '风险管理', aliases: ['风险监测', '风险经理', '押品管理'] },
  ],
} as const satisfies IndustryDirections;
