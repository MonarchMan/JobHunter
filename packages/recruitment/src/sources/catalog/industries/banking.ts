import { bankingDirections } from '../../../domain/job/industries/banking.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as bankofbeijing } from '../../companies/bankofbeijing/catalog.js';
import { companySourceMember as mintai } from '../../companies/mintai/catalog.js';
import { companySourceMember as ghbank } from '../../companies/ghbank/catalog.js';
import { companySourceMember as smbccn } from '../../companies/smbccn/catalog.js';
import { companySourceMember as czcb } from '../../companies/czcb/catalog.js';
import { companySourceMember as hxb } from '../../companies/hxb/catalog.js';
import { companySourceMember as citiccard } from '../../companies/citiccard/catalog.js';
import { companySourceMember as gzcb } from '../../companies/gzcb/catalog.js';
import { companySourceMember as tzbank } from '../../companies/tzbank/catalog.js';
import { companySourceMember as fjhxbank } from '../../companies/fjhxbank/catalog.js';
import { companySourceMember as bolz } from '../../companies/bolz/catalog.js';
import { companySourceMember as zzbank } from '../../companies/zzbank/catalog.js';
import { companySourceMember as szrcb } from '../../companies/szrcb/catalog.js';
import { companySourceMember as webank } from '../../companies/webank/catalog.js';
import { companySourceMember as cmbchina } from '../../companies/cmbchina/catalog.js';
import { companySourceMember as icbc } from '../../companies/icbc/catalog.js';

/** 银行及独立招聘的专营机构，门户中保留实际发布单位。 */
export const bankingIndustryPackage: IndustrySourcePackage = {
  ...bankingDirections,
  industry: '银行',
  version: '0.1.0',
  enabledByDefault: false,
  extension: {
    media: {
      'industry.banking': 'bank.svg',
      'company.bankofbeijing': 'bankofbeijing.png',
      'company.mintai': 'mintai.png',
      'company.ghbank': 'ghbank.png',
      'company.smbccn': 'smbccn.jpg',
      'company.czcb': 'czcb.png',
      'company.hxb': 'hxb.png',
      'company.citiccard': 'citiccard.png',
      'company.gzcb': 'gzcb.png',
      'company.tzbank': 'tzbank.png',
      'company.fjhxbank': 'fjhxbank.png',
      'company.bolz': 'bolz.png',
      'company.zzbank': 'zzbank.png',
      'company.szrcb': 'szrcb.png',
      'company.webank': 'webank.png',
      'company.cmbchina': 'cmbchina.png',
      'company.icbc': 'icbc.png',
    },
    description:
      '商业银行为个人和企业办理存款、贷款与支付结算业务。比如一家工厂接到新订单，要先采购原料，等交货后才能收到货款。银行可以根据工厂的经营状况和还款能力提供流动资金贷款，填补从备料到回款之间的资金缺口。\n\n' +
      '这笔业务需要多支团队协作。当地分支行了解工厂的订单和资金需求，授信审批人员评估贷款额度和期限，放款后还有人跟踪资金用途与回款情况。总行通常负责制定全行的信贷政策、建设各地网点共用的业务系统。\n\n' +
      '银行插件汇集了股份制银行、城商行、农商行和外资银行的官网招聘，方便你按城市和招聘机构挑选职位。独立招聘的中信银行信用卡中心也有自己的入口。\n\n' +
      '## 从服务对象读懂岗位\n\n' +
      '- 综合柜员通常在营业网点为客户办理开户、支付结算等业务，工作中需要核对凭证和交易信息。\n' +
      '- 对公客户经理服务企业，常涉及授信和结算。零售客户经理更多接触个人客户，理财经理则侧重财富管理。\n' +
      '- 风险管理岗也有分工。读职位描述时，留意团队需要你审查单笔授信申请、跟踪贷后风险，还是分析一批客户的风险变化。\n\n' +
      '## 比较同城的校招机会\n\n' +
      '在「来源」同步北京银行和华夏银行的校招职位。打开「官网职位」，在「公司」里同时选中两家银行，填入目标城市，将「招聘类别」设为「校招」。\n\n' +
      '遇到「管理培训生」或「综合培养岗」时，打开招聘公告看看入职后在哪个网点或部门轮岗、培养期满如何定岗。招聘单位和最终工作地点可能不同。',
  },
  companies: [
    bankofbeijing,
    mintai,
    ghbank,
    smbccn,
    czcb,
    hxb,
    citiccard,
    gzcb,
    tzbank,
    fjhxbank,
    bolz,
    zzbank,
    szrcb,
    webank,
    cmbchina,
    icbc,
  ],
};
