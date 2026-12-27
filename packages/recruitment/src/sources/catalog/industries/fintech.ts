import { fintechDirections } from '../../../domain/job/industries/fintech.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as eastmoney } from '../../companies/eastmoney/catalog.js';
import { companySourceMember as youcash } from '../../companies/youcash/catalog.js';
import { companySourceMember as waterdrop } from '../../companies/waterdrop/catalog.js';
import { companySourceMember as tigertech } from '../../companies/tigertech/catalog.js';
import { companySourceMember as yusys } from '../../companies/yusys/catalog.js';
import { companySourceMember as csii } from '../../companies/csii/catalog.js';
import { companySourceMember as duxiaoman } from '../../companies/duxiaoman/catalog.js';
import { companySourceMember as lianlian } from '../../companies/lianlian/catalog.js';
import { companySourceMember as ths } from '../../companies/ths/catalog.js';
import { companySourceMember as lexin } from '../../companies/lexin/catalog.js';
import { companySourceMember as futu } from '../../companies/futu/catalog.js';
import { companySourceMember as antgroup } from '../../companies/antgroup/catalog.js';
import { companySourceMember as unionpay } from '../../companies/unionpay/catalog.js';

/** 金融信息、消费金融、保险和银行软件企业。 */
export const fintechIndustryPackage: IndustrySourcePackage = {
  ...fintechDirections,
  industry: '金融科技',
  version: '0.1.0',
  enabledByDefault: false,
  extension: {
    media: {
      'industry.fintech': 'wallet.svg',
      'company.eastmoney': 'eastmoney.png',
      'company.youcash': 'youcash.png',
      'company.waterdrop': 'waterdrop.png',
      'company.tigertech': 'tigertech.png',
      'company.yusys': 'yusys.png',
      'company.csii': 'csii.png',
      'company.duxiaoman': 'duxiaoman.png',
      'company.lianlian': 'lianlian.ico',
      'company.ths': 'ths.ico',
      'company.lexin': 'lexin.ico',
      'company.futu': 'futu.webp',
      'company.antgroup': 'antgroup.png',
      'company.unionpay': 'unionpay.png',
    },
    description:
      '金融科技指的是用软件、数据分析等技术改进金融服务，或创造新的服务方式。过去办理一项业务，客户常常要把纸质材料交到柜台，等工作人员录入和核对。如今，部分业务可以在手机上完成身份核验、提交申请、查询办理进度。\n\n' +
      '以线上保险理赔为例，用户拍照上传医疗票据后，系统识别医院、日期和金额，按保单条款核对费用，把缺少材料或信息不符的申请交给人工复核。用户看到的只是一个上传页面，背后还有负责单据识别、理赔规则和客户信息保护的团队。\n\n' +
      '金融科技插件收录了东方财富、同花顺等金融信息服务平台，也涵盖消费信贷、互联网保险、支付和银行软件。你可以在这里找面向个人用户的产品岗位，也可以了解宇信科技、科蓝软件等为银行开发系统的团队。\n\n' +
      '## 一笔交易背后的不同分工\n\n' +
      '- 支付产品经理设计收银、退款和对账流程，还要考虑扣款成功但商户没收到结果时，用户该怎么办。\n' +
      '- 风险建模工程师用历史交易数据训练模型，估计每笔交易的风险，再用新数据检验预测是否准确。\n' +
      '- 风控策略分析师结合模型评分和业务规则，决定哪些交易需要额外核验，再跟踪拦截效果和对正常用户的影响。\n\n' +
      '## 找到更适合自己的风控岗\n\n' +
      '以度小满校招为例，启用插件后在「来源」同步校招职位，进入「官网职位」，选中度小满，分别搜索「策略」和「模型」。\n\n' +
      '如果你擅长分析业务指标，可以先读需要评估策略效果的职位。做过机器学习项目，则可以重点看职责中是否包含样本构建、特征选择和模型验证。',
  },
  companies: [
    eastmoney,
    youcash,
    waterdrop,
    tigertech,
    yusys,
    csii,
    duxiaoman,
    lianlian,
    ths,
    lexin,
    futu,
    antgroup,
    unionpay,
  ],
};
