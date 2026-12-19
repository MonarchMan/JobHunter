import { isDeepStrictEqual } from 'node:util';
import * as customRuntimes from './custom-runtimes.js';
import {
  firstPartyIndustryPackages,
  type CompanySourceMember,
  type IndustrySourcePackage,
} from './industry-packages.js';
import {
  composeSourceRuntime,
  indexCompanyRuntimes,
  type CompanySourceRuntime,
  type SourceComposition,
} from './runtime.js';

/** 静态供应的专用实现不决定行业归属或启用状态。 */
const available = indexCompanyRuntimes(Object.values(customRuntimes));

/** 行业只能裁剪专用企业的范围，不能重定义公司、渠道、来源配置或其绑定的实现。 */
function selectRuntime(member: CompanySourceMember): CompanySourceRuntime[] {
  const runtime = available.get(member.key);
  if (!runtime) return [];
  if (runtime.member === member) return [runtime];

  // 1、严格从原渠道下按 ID 选取，避免把同企业其他渠道的实现挂到当前渠道。
  const selected = new Set<string>();
  const catalog = member.catalog.map(({ channel, sources }) => {
    const entry = runtime.member.catalog.find((item) => item.channel.id === channel.id);
    if (!entry) throw new TypeError(`Company runtime mismatch: ${member.key}`);
    return {
      ...entry,
      sources: sources.map(({ id }) => {
        const source = entry.sources.find((item) => item.id === id);
        if (!source) throw new TypeError(`Company runtime mismatch: ${member.key}`);
        selected.add(source.adapterKey);
        return source;
      }),
    };
  });
  if (!isDeepStrictEqual({ ...runtime.member, catalog }, member))
    throw new TypeError(`Company runtime mismatch: ${member.key}`);
  // 2、保留注册函数身份，交给通用组合器核对跨行业冲突及漏注册。
  const adapters = Object.fromEntries(
    Object.entries(runtime.adapters).filter(([key]) => selected.has(key)),
  );
  return [{ member, adapters }];
}

/** 宿主只选择一次纯清单。显式空数组生成空目录，行业顺序与成员顺序无需在执行侧重复声明。 */
export function createFirstPartySourceComposition(
  packages: readonly IndustrySourcePackage[] = firstPartyIndustryPackages,
): SourceComposition {
  return composeSourceRuntime(
    packages.map((manifest) => ({
      manifest,
      companies: manifest.companies.flatMap(selectRuntime),
    })),
  );
}

export * from './runtime.js';
