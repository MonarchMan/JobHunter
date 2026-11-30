import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as byd } from '../../companies/byd/catalog.js';
import { companySourceMember as nio } from '../../companies/nio/catalog.js';
import { companySourceMember as xpeng } from '../../companies/xpeng/catalog.js';
import { companySourceMember as lixiang } from '../../companies/lixiang/catalog.js';
import { companySourceMember as momenta } from '../../companies/momenta/catalog.js';
import { companySourceMember as horizon } from '../../companies/horizon/catalog.js';

/** 智能汽车行业插件；互联网中的小米、华为暂不加入。 */
export const smartAutoIndustryPackage: IndustrySourcePackage = {
  key: 'smart-auto',
  industry: '智能汽车',
  companies: [byd, nio, xpeng, lixiang, momenta, horizon],
};
