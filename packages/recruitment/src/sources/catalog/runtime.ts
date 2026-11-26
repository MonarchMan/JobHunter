import { AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourcePlugin, IndustrySourcePackage } from './industry-package.js';
import { composeIndustryCatalog, physicalSourceCatalog } from './industry-package.js';
import type { FirstPartySourceChannelSeed } from './types.js';

/** 公司运行时与其纯目录绑定，注册只写入组合器提供的临时注册表。 */
export interface CompanySourceRuntime {
  readonly plugin: CompanySourcePlugin;
  readonly registerAdapters: (registry: AdapterRegistry) => void;
}
/** 一个行业的静态执行实现，顺序必须和纯目录一致。 */
export interface IndustrySourceRuntime {
  readonly manifest: IndustrySourcePackage;
  readonly companies: readonly CompanySourceRuntime[];
}
/** 宿主一次组合的执行上下文，Worker 不再自行选择默认行业。 */
export interface SourceComposition {
  readonly catalog: readonly FirstPartySourceChannelSeed[];
  readonly registry: AdapterRegistry;
  readonly rateLimits: ReadonlyMap<
    string,
    { readonly requestsPerMinute: number; readonly burst: number }
  >;
}
/** 校验纯目录与所有执行实现，再返回完整注册表；异常时不暴露半套结果。 */
export function composeSourceRuntime(
  packages: readonly IndustrySourceRuntime[],
): SourceComposition {
  const catalog = composeIndustryCatalog(packages.map((value) => value.manifest));
  const registry = new AdapterRegistry();
  // 1、校验每个公司自己的注册集合，防止由另一个插件偶然补齐缺失实现。
  for (const sourcePackage of packages) {
    if (sourcePackage.companies.length !== sourcePackage.manifest.companies.length)
      throw new TypeError(`Industry runtime mismatch: ${sourcePackage.manifest.key}`);
    for (const [index, runtime] of sourcePackage.companies.entries()) {
      if (runtime.plugin !== sourcePackage.manifest.companies[index])
        throw new TypeError(`Company runtime mismatch: ${runtime.plugin.key}`);
      const local = new AdapterRegistry();
      runtime.registerAdapters(local);
      const sources = physicalSourceCatalog(runtime.plugin.catalog);
      const declared = new Set(sources.map((value) => value.source.adapterKey));
      for (const key of local.keys())
        if (!declared.has(key)) throw new TypeError(`Undeclared adapter: ${key}`);
      for (const { company, source } of sources) {
        if (source.supportStatus === 'blocked' && !local.keys().includes(source.adapterKey))
          continue;
        const resolved = local.resolve(source.adapterKey, source.config);
        if (resolved.metadata.company.slug !== company.slug)
          throw new TypeError(`Adapter company mismatch: ${source.adapterKey}`);
        registry.register(resolved.adapter);
      }
    }
  }
  // 2、同一目录同时派生来源限流，避免宿主和执行线程使用不同来源集合。
  const rateLimits = new Map(
    physicalSourceCatalog(catalog).map(({ source }) => [
      source.adapterKey,
      source.defaultRateLimit,
    ]),
  );
  return { catalog, registry, rateLimits };
}
