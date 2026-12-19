import * as customRuntimes from './custom-runtimes.js';
import { firstPartyIndustryPackages, type IndustrySourcePackage } from './industry-packages.js';
import { composeSourceRuntime, indexCompanyRuntimes, type SourceComposition } from './runtime.js';

/** 静态供应的专用实现不决定行业归属或启用状态。 */
const available = indexCompanyRuntimes(Object.values(customRuntimes));

/** 宿主只选择一次纯清单。显式空数组生成空目录，行业顺序与成员顺序无需在执行侧重复声明。 */
export function createFirstPartySourceComposition(
  packages: readonly IndustrySourcePackage[] = firstPartyIndustryPackages,
): SourceComposition {
  return composeSourceRuntime(
    packages.map((manifest) => ({
      manifest,
      companies: manifest.companies.flatMap((member) => available.get(member.key) ?? []),
    })),
  );
}

export * from './runtime.js';
