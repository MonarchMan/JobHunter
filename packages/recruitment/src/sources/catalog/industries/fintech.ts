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
    },
    description:
      '覆盖金融信息服务、消费金融、互联网保险与银行软件。启用后可按企业同步官网职位，查看风控策略、风险建模和金融产品等岗位。',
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
  ],
};
