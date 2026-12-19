import {
  firstPartyIndustryDirections,
  type FirstPartyIndustryKey,
} from '../../domain/job/directions.js';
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

/** 稳定键必须与纯方向目录一一对应，这里的书写顺序不参与装配。 */
const packagesByKey: Readonly<Record<FirstPartyIndustryKey, IndustrySourcePackage>> = {
  'artificial-intelligence': artificialIntelligenceIndustryPackage,
  banking: bankingIndustryPackage,
  'embodied-intelligence': embodiedIntelligenceIndustryPackage,
  fintech: fintechIndustryPackage,
  gaming: gamingIndustryPackage,
  'internet-technology': internetTechnologyIndustryPackage,
  'new-energy': newEnergyIndustryPackage,
  'quant-securities': quantSecuritiesIndustryPackage,
  semiconductor: semiconductorIndustryPackage,
  'smart-auto': smartAutoIndustryPackage,
  'smart-manufacturing': smartManufacturingIndustryPackage,
  telecom: telecomIndustryPackage,
};

/** Web、CLI 和 Worker 沿用同一个编译期顺序，拒绝错配的清单或单独维护的方向副本。 */
export const firstPartyIndustryPackages: readonly IndustrySourcePackage[] =
  firstPartyIndustryDirections.map(({ key, jobDirections }) => {
    const pack = packagesByKey[key];
    if (pack.key !== key || pack.jobDirections !== jobDirections)
      throw new TypeError(`Mismatched industry direction registration: ${key}`);
    return pack;
  });
/** 默认宿主的纯目录，不导入适配器、数据库或浏览器。 */
export const firstPartySourceCatalog = composeIndustryCatalog(firstPartyIndustryPackages);
/** 默认物理来源从渠道目录派生，避免两份事实。 */
export const firstPartyPhysicalSourceCatalog = physicalSourceCatalog(firstPartySourceCatalog);
export * from './types.js';
export * from './industry-package.js';
