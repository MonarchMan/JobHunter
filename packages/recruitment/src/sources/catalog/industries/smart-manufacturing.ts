import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as dji } from '../../companies/dji/catalog.js';
import { companySourceMember as inovance } from '../../companies/inovance/catalog.js';
import { companySourceMember as hikrobot } from '../../companies/hikrobot/catalog.js';
import { companySourceMember as estun } from '../../companies/estun/catalog.js';
import { companySourceMember as lead } from '../../companies/lead/catalog.js';
import { companySourceMember as unitree } from '../../companies/unitree/catalog.js';

/** 智能制造的六家公司纯清单，不加载网络、浏览器或持久化实现。 */
export const smartManufacturingIndustryPackage: IndustrySourcePackage = {
  key: 'smart-manufacturing',
  industry: '智能制造',
  companies: [dji, inovance, hikrobot, estun, lead, unitree],
};
