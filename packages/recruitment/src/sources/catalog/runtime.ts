import { AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import type {
  CompanySourceMember,
  IndustryDirectory,
  IndustrySourcePackage,
} from './industry-package.js';
import { composeIndustryDirectory, physicalSourceCatalog } from './industry-package.js';

/** 公司运行时与其纯目录绑定，注册只写入组合器提供的临时注册表。 */
export interface CompanySourceRuntime {
  readonly member: CompanySourceMember;
  /** 每个键注册一个入口。共享来源直接引用同一函数，不复制或包装实现。 */
  readonly adapters: Readonly<Record<string, (registry: AdapterRegistry) => void>>;
}
/** 一个行业的静态执行实现，顺序必须和纯目录一致。 */
export interface IndustrySourceRuntime {
  readonly manifest: IndustrySourcePackage;
  readonly companies: readonly CompanySourceRuntime[];
}
/** 宿主一次组合的执行上下文，Worker 不再自行选择默认行业。 */
export interface SourceComposition extends IndustryDirectory {
  readonly packages: readonly IndustrySourcePackage[];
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
  const manifests = packages.map((value) => value.manifest);
  const directory = composeIndustryDirectory(manifests);
  const registry = new AdapterRegistry();
  const owners = new Map<string, ((registry: AdapterRegistry) => void) | undefined>();
  // 1、校验每个公司自己的注册集合，防止由另一个插件偶然补齐缺失实现。
  for (const sourcePackage of packages) {
    if (sourcePackage.companies.length !== sourcePackage.manifest.companies.length)
      throw new TypeError(`Industry runtime mismatch: ${sourcePackage.manifest.key}`);
    for (const [index, runtime] of sourcePackage.companies.entries()) {
      if (runtime.member !== sourcePackage.manifest.companies[index])
        throw new TypeError(`Company runtime mismatch: ${runtime.member.key}`);
      const sources = physicalSourceCatalog(runtime.member.catalog);
      const declared = new Set(sources.map((value) => value.source.adapterKey));
      const adapters = new Map(Object.entries(runtime.adapters));
      for (const key of adapters.keys())
        if (!declared.has(key)) throw new TypeError(`Undeclared adapter: ${key}`);
      for (const { company, source } of sources) {
        const key = source.adapterKey;
        const register = adapters.get(key);
        if (!register && source.supportStatus !== 'blocked')
          throw new TypeError(`No adapter is registered for key: ${key}`);
        // 1.a、共享来源的实现也必须一致，不能由装配顺序决定执行代码。
        if (owners.has(key)) {
          if (owners.get(key) !== register)
            throw new TypeError(`Conflicting adapter implementation: ${key}`);
          continue;
        }
        owners.set(key, register);
        if (!register) continue;
        const local = new AdapterRegistry();
        register(local);
        const resolved = local.resolve(key, source.config);
        if (local.keys().length !== 1) throw new TypeError(`Unexpected additional adapter: ${key}`);
        if (resolved.metadata.company.slug !== company.slug)
          throw new TypeError(`Adapter company mismatch: ${source.adapterKey}`);
        // 1.b、Web 按目录展示入口，Worker 按目录限流。适配器不能另行声明不同的入口类型和预算。
        if (resolved.metadata.recruitmentType !== source.recruitmentType)
          throw new TypeError(`Adapter recruitment type mismatch: ${key}`);
        // 标准协议从同一声明生成采集和展示入口，定制站点可单独指定展示页。
        if (runtime.member.protocol && resolved.metadata.canonicalEntryUrl !== source.baseUrl)
          throw new TypeError(`Adapter portal mismatch: ${key}`);
        const rate = resolved.metadata.defaultRateLimit;
        if (
          rate.requestsPerMinute !== source.defaultRateLimit.requestsPerMinute ||
          rate.burst !== source.defaultRateLimit.burst
        )
          throw new TypeError(`Adapter rate limit mismatch: ${key}`);
        registry.register(resolved.adapter);
      }
    }
  }
  // 2、同一目录同时派生来源限流，避免宿主和执行线程使用不同来源集合。
  const rateLimits = new Map(
    physicalSourceCatalog(directory.catalog).map(({ source }) => [
      source.adapterKey,
      source.defaultRateLimit,
    ]),
  );
  return { ...directory, packages: manifests, registry, rateLimits };
}
