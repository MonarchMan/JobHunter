import type { IndustryDirections } from '../direction-contract.js';

/** 支行柜面、客户服务与风险管理依据具体职称区分。 */
export const bankingDirections = {
  key: 'banking',
  jobDirections: [
    // 仅收录带有开发、运维等职责的职称，培训项目和金融科技部门名不推断岗位方向。
    { family: '研发', name: '后端', aliases: ['后台开发岗'] },
    {
      family: '研发',
      name: '银行系统开发',
      aliases: ['银行核心系统开发', '银行系统研发', '银行核心系统研发'],
    },
    { family: '运营', name: '银行系统运维', aliases: ['银行核心系统运维'] },
    { family: '运营', name: '柜面服务', aliases: ['综合柜员', '银行柜员', '分行柜员'] },
    { family: '产品', name: '信用卡产品', aliases: ['信用卡产品经理'] },
    {
      family: '销售',
      name: '财富管理顾问',
      aliases: ['理财经理', '理财顾问', '财富顾问岗', '私人银行家'],
    },
    {
      family: '销售',
      name: '对公客户经理',
      aliases: [
        '公司客户经理',
        '公司业务客户经理',
        '公司金融客户经理',
        '公司高级客户经理',
        '大中企业客户经理',
      ],
    },
    { family: '销售', name: '零售客户经理', aliases: ['小微客户经理', '微贷客户经理'] },
    { family: '销售', name: '客户经理助理' },
    { family: '职能', name: '风险管理', aliases: ['风险监测', '风险经理', '押品管理'] },
    {
      family: '职能',
      name: '授信审查',
      aliases: ['授信审批岗', '信贷审查岗', '信贷审批岗', '审贷官'],
    },
    { family: '职能', name: '内部审计', aliases: ['业务审计岗', '稽核审计岗', '内审专员'] },
  ],
} as const satisfies IndustryDirections;
