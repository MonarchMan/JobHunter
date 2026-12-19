import {
  composeIndustryCatalog,
  physicalSourceCatalog,
  type IndustrySourcePackage,
} from './industry-package.js';
import { internetTechnologyIndustryPackage } from './industries/internet-technology.js';
import { smartAutoIndustryPackage } from './industries/smart-auto.js';
import { smartManufacturingIndustryPackage } from './industries/smart-manufacturing.js';
import { semiconductorIndustryPackage } from './industries/semiconductor.js';
import { newEnergyIndustryPackage } from './industries/new-energy.js';
import { artificialIntelligenceIndustryPackage } from './industries/artificial-intelligence.js';
import { embodiedIntelligenceIndustryPackage } from './industries/embodied-intelligence.js';
import { fintechIndustryPackage } from './industries/fintech.js';
import { telecomIndustryPackage } from './industries/telecom.js';
import { gamingIndustryPackage } from './industries/gaming.js';
import { bankingIndustryPackage } from './industries/banking.js';
import { quantSecuritiesIndustryPackage } from './industries/quant-securities.js';

/** Web、CLI 和 Worker 共用的编译期行业选择清单。 */
export const firstPartyIndustryPackages: readonly IndustrySourcePackage[] = [
  internetTechnologyIndustryPackage,
  smartAutoIndustryPackage,
  smartManufacturingIndustryPackage,
  semiconductorIndustryPackage,
  newEnergyIndustryPackage,
  artificialIntelligenceIndustryPackage,
  embodiedIntelligenceIndustryPackage,
  fintechIndustryPackage,
  telecomIndustryPackage,
  gamingIndustryPackage,
  bankingIndustryPackage,
  quantSecuritiesIndustryPackage,
];
/** 默认宿主的纯目录，不导入适配器、数据库或浏览器。 */
export const firstPartySourceCatalog = composeIndustryCatalog(firstPartyIndustryPackages);
/** 默认物理来源从渠道目录派生，避免两份事实。 */
export const firstPartyPhysicalSourceCatalog = physicalSourceCatalog(firstPartySourceCatalog);
export * from './types.js';
export * from './industry-package.js';
