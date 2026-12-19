import { firstPartyIndustryPackages } from './industry-packages.js';
import { internetTechnologyRuntime } from './industries/internet-technology-runtime.js';
import { smartAutoRuntime } from './industries/smart-auto-runtime.js';
import { smartManufacturingRuntime } from './industries/smart-manufacturing-runtime.js';
import { semiconductorRuntime } from './industries/semiconductor-runtime.js';
import { newEnergyRuntime } from './industries/new-energy-runtime.js';
import { artificialIntelligenceRuntime } from './industries/artificial-intelligence-runtime.js';
import { embodiedIntelligenceRuntime } from './industries/embodied-intelligence-runtime.js';
import { fintechRuntime } from './industries/fintech-runtime.js';
import { telecomRuntime } from './industries/telecom-runtime.js';
import { gamingRuntime } from './industries/gaming-runtime.js';
import { bankingRuntime } from './industries/banking-runtime.js';
import { quantSecuritiesRuntime } from './industries/quant-securities-runtime.js';
import {
  composeSourceRuntime,
  type IndustrySourceRuntime,
  type SourceComposition,
} from './runtime.js';

/** 一方静态运行时供应集合，不决定启用哪些行业。 */
const availableRuntimes: readonly IndustrySourceRuntime[] = [
  internetTechnologyRuntime,
  smartAutoRuntime,
  smartManufacturingRuntime,
  semiconductorRuntime,
  newEnergyRuntime,
  artificialIntelligenceRuntime,
  embodiedIntelligenceRuntime,
  fintechRuntime,
  telecomRuntime,
  gamingRuntime,
  bankingRuntime,
  quantSecuritiesRuntime,
];
/** 按纯清单选择运行时；未声明的实现不能静默回退或被自动启用。 */
export function createFirstPartySourceComposition(): SourceComposition {
  return composeSourceRuntime(
    firstPartyIndustryPackages.map((manifest) => {
      const runtime = availableRuntimes.find((value) => value.manifest === manifest);
      if (!runtime) throw new TypeError(`Missing industry runtime: ${manifest.key}`);
      return runtime;
    }),
  );
}
export * from './runtime.js';
