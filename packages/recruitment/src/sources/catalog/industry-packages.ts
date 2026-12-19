import {
  firstPartyIndustryDirections,
  type FirstPartyIndustryKey,
} from '../../domain/job/directions.js';
import {
  composeIndustryDirectory,
  physicalSourceCatalog,
  type IndustryDirectory,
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

/** 只冻结内置清单的纯对象与数组，防止复用期间配置被改写。外部组合不修改输入。 */
function freezeDeclaration(value: unknown): void {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const child of Object.values(value)) freezeDeclaration(child);
}

// 1、内置清单在本进程内只校验和合并一次。归属映射保留在模块内，不向宿主暴露可写的 Map。
const directory = composeIndustryDirectory(firstPartyIndustryPackages);
freezeDeclaration(firstPartyIndustryPackages);
freezeDeclaration(directory.catalog);
freezeDeclaration(directory.jobDirections);
for (const ids of directory.companyIdsByIndustry.values()) Object.freeze(ids);

/** 默认宿主的纯目录，不导入适配器、数据库或浏览器。 */
export const firstPartySourceCatalog = directory.catalog;
/** 默认物理来源从渠道目录派生，避免两份事实。 */
export const firstPartyPhysicalSourceCatalog = physicalSourceCatalog(firstPartySourceCatalog);

/** 2、只复用完全相同的有序清单。按键替换、增减或重排插件必须重新执行组合校验。 */
export function resolveIndustryDirectory(
  packages: readonly IndustrySourcePackage[] = firstPartyIndustryPackages,
): IndustryDirectory {
  if (
    packages.length !== firstPartyIndustryPackages.length ||
    !firstPartyIndustryPackages.every((pack, index) => packages[index] === pack)
  )
    return composeIndustryDirectory(packages);
  return { ...directory, companyIdsByIndustry: new Map(directory.companyIdsByIndustry) };
}

export * from './types.js';
export * from './industry-package.js';
