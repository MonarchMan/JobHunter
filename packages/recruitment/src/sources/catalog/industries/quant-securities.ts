import { quantSecuritiesDirections } from '../../../domain/job/industries/quant-securities.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as quantpi } from '../../companies/quantpi/catalog.js';
import { companySourceMember as pine } from '../../companies/pine/catalog.js';
import { companySourceMember as galaxyderivatives } from '../../companies/galaxyderivatives/catalog.js';
import { companySourceMember as qianxiang } from '../../companies/qianxiang/catalog.js';
import { companySourceMember as yanfu } from '../../companies/yanfu/catalog.js';
import { companySourceMember as csc108 } from '../../companies/csc108/catalog.js';
import { companySourceMember as dwzq } from '../../companies/dwzq/catalog.js';
import { companySourceMember as nesc } from '../../companies/nesc/catalog.js';
import { companySourceMember as foundersc } from '../../companies/foundersc/catalog.js';
import { companySourceMember as ebscn } from '../../companies/ebscn/catalog.js';
import { companySourceMember as guosen } from '../../companies/guosen/catalog.js';
import { companySourceMember as cicc } from '../../companies/cicc/catalog.js';
import { companySourceMember as ubiquant } from '../../companies/ubiquant/catalog.js';
import { companySourceMember as mhfunds } from '../../companies/mhfunds/catalog.js';
import { companySourceMember as htsec } from '../../companies/htsec/catalog.js';
import { companySourceMember as thfund } from '../../companies/thfund/catalog.js';
import { companySourceMember as jsfund } from '../../companies/jsfund/catalog.js';
import { companySourceMember as cmschina } from '../../companies/cmschina/catalog.js';

/** 量化机构、衍生品公司和证券公司按公开招聘主体独立接入。 */
export const quantSecuritiesIndustryPackage: IndustrySourcePackage = {
  ...quantSecuritiesDirections,
  industry: '量化与证券',
  version: '0.1.0',
  enabledByDefault: false,
  extension: {
    media: {
      'industry.quant-securities': 'chart.svg',
      'company.quantpi': 'quantpi.jpg',
      'company.pine': 'pine.jpg',
      'company.galaxyderivatives': 'galaxyderivatives.png',
      'company.qianxiang': 'qianxiang.jpg',
      'company.yanfu': 'yanfu.svg',
      'company.csc108': 'csc108.png',
      'company.dwzq': 'dwzq.png',
      'company.nesc': 'nesc.jpg',
      'company.foundersc': 'foundersc.png',
      'company.ebscn': 'ebscn.png',
      'company.guosen': 'guosen.png',
      'company.cicc': 'cicc.png',
      'company.ubiquant': 'ubiquant.png',
      'company.mhfunds': 'mhfunds.jpg',
      'company.htsec': 'htsec.png',
      'company.thfund': 'thfund.png',
      'company.jsfund': 'jsfund.svg',
      'company.cmschina': 'cmschina.png',
    },
    description:
      '证券市场把需要融资的企业和寻找投资机会的投资者联系起来。企业发行股票、债券时，证券公司可以协助准备发行材料，向投资者销售证券。证券上市交易后，券商还为投资者提供交易渠道、研究报告和资产管理等服务。\n\n' +
      '量化投资是分析市场和管理投资组合的一种方法。研究人员把投资想法写成可以计算、检验的规则。例如，要比较不同公司的盈利稳定性，就得先确定看几年的财报、用什么指标衡量波动、怎样处理行业差异。量化投资机构和券商的研究、资管团队都可能用到这些方法。\n\n' +
      '量化与证券插件汇集了衍复投资、银河德睿、国信证券和中金公司等机构的官网招聘。除了量化投资和衍生品业务，你还可以在这里查看券商的金融工程、合规管理和投资顾问岗位。\n\n' +
      '## 研究策略，还是搭建交易系统？\n\n' +
      '- 量化研究员用市场数据检验假设，分析历史回测结果，判断策略换一个时间段后表现是否稳定。\n' +
      '- 量化开发工程师为研究团队整理数据、搭建回测工具，让不同研究员能重复运行和比较实验。\n' +
      '- 交易系统工程师负责实时处理行情、订单和成交回报，关注系统延迟、稳定性和异常恢复。\n\n' +
      '## 从一段项目经历开始找实习\n\n' +
      '假设你用 Python 写过回测程序，在「来源」同步衍复投资和国信证券的实习职位后，进入「官网职位」，按公司和「实习」筛选，分别查看「量化研究」和「量化开发」两类结果。\n\n' +
      '读岗位说明时，看看团队希望你解释策略为什么有效，还是解决回测速度慢、数据难复用的问题。即使都要求 Python，面试时值得展开的项目细节也不同。',
  },
  companies: [
    quantpi,
    pine,
    galaxyderivatives,
    qianxiang,
    yanfu,
    csc108,
    dwzq,
    nesc,
    foundersc,
    ebscn,
    guosen,
    cicc,
    ubiquant,
    mhfunds,
    htsec,
    thfund,
    jsfund,
    cmschina,
  ],
};
