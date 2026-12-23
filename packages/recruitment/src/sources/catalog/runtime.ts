import { isDeepStrictEqual } from 'node:util';
import { AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import {
  physicalSourceCatalog,
  type CompanySourceMember,
  type IndustryDirectory,
  type IndustrySourcePackage,
} from './industry-package.js';
import { resolveIndustryDirectory } from './industry-packages.js';
import { withOfficialSyncPageSize } from './official-page-size.js';
import { officialCategories } from './official-categories.js';
import { createProtocolRuntime } from './protocol-runtime.js';
import type { FirstPartySourceSeed } from './types.js';

/** 每个函数只注册一个入口，共享专用来源必须引用相同函数。 */
type RegisterAdapter = (registry: AdapterRegistry) => void;

/** 企业实现与声明的纯目录绑定。 */
export interface CompanySourceRuntime {
  readonly member: CompanySourceMember;
  readonly adapters: Readonly<Record<string, RegisterAdapter>>;
}

/** 行业只需提供专用实现，标准协议和人工入口由清单直接解析。 */
export interface IndustrySourceRuntime {
  readonly manifest: IndustrySourcePackage;
  readonly companies: readonly CompanySourceRuntime[];
}

/** 宿主一次组合的执行上下文，Worker 不再自行选择默认行业。 */
export interface SourceComposition extends IndustryDirectory {
  readonly packages: readonly IndustrySourcePackage[];
  readonly registry: AdapterRegistry;
  readonly rateLimits: ReadonlyMap<string, FirstPartySourceSeed['source']['defaultRateLimit']>;
}

/** 按稳定公司键匹配专用实现，禁止用重复声明覆盖先前实现。 */
export function indexCompanyRuntimes(
  companies: readonly CompanySourceRuntime[],
): ReadonlyMap<string, CompanySourceRuntime> {
  const index = new Map<string, CompanySourceRuntime>();
  for (const runtime of companies) {
    const key = runtime.member.key;
    if (index.has(key)) throw new TypeError(`Duplicate company runtime: ${key}`);
    index.set(key, runtime);
  }
  return index;
}

/** 按清单选择唯一的执行路径。缺少实现的非阻塞来源由组合器按具体来源键报告。 */
function companyAdapters(
  member: CompanySourceMember,
  custom: CompanySourceRuntime | undefined,
): CompanySourceRuntime['adapters'] {
  if (custom) {
    if (member.protocol || !isDeepStrictEqual(member, custom.member))
      throw new TypeError(`Company runtime mismatch: ${member.key}`);
    return custom.adapters;
  }
  return member.protocol ? createProtocolRuntime(member).adapters : {};
}

/** 隔离执行注册函数，拒绝跨公司、额外注册及入口类型和预算漂移。 */
function registerSource(
  registry: AdapterRegistry,
  register: RegisterAdapter,
  { company, source }: FirstPartySourceSeed,
  standard: boolean,
): void {
  const key = source.adapterKey;
  const local = new AdapterRegistry();
  register(local);
  const { adapter, metadata } = local.resolve(key, withOfficialSyncPageSize(key, source.config));
  if (local.keys().length !== 1) throw new TypeError(`Unexpected additional adapter: ${key}`);
  if (metadata.company.slug !== company.slug)
    throw new TypeError(`Adapter company mismatch: ${key}`);
  if (metadata.recruitmentType !== source.recruitmentType)
    throw new TypeError(`Adapter recruitment type mismatch: ${key}`);
  // 标准协议从同一声明生成采集和展示入口，定制站点可单独指定展示页。
  if (standard && metadata.canonicalEntryUrl !== source.baseUrl)
    throw new TypeError(`Adapter portal mismatch: ${key}`);
  const rate = metadata.defaultRateLimit;
  if (
    rate.requestsPerMinute !== source.defaultRateLimit.requestsPerMinute ||
    rate.burst !== source.defaultRateLimit.burst
  )
    throw new TypeError(`Adapter rate limit mismatch: ${key}`);
  const categories = officialCategories.get(key);
  registry.register(categories ? { ...adapter, categories } : adapter);
}

/** 校验所有来源的实现和配置后返回完整注册表；异常时不暴露半套结果。 */
export function composeSourceRuntime(
  packages: readonly IndustrySourceRuntime[],
): SourceComposition {
  // 1、先核对所有归属、共享来源及其协议参数，再执行静态注册函数。
  const manifests = packages.map((value) => value.manifest);
  const directory = resolveIndustryDirectory(manifests);
  const registry = new AdapterRegistry();
  const owners = new Map<string, RegisterAdapter | undefined>();
  for (const { manifest, companies } of packages) {
    const custom = indexCompanyRuntimes(companies);
    const members = new Set(manifest.companies.map((member) => member.key));
    for (const key of custom.keys())
      if (!members.has(key)) throw new TypeError(`Company runtime mismatch: ${key}`);

    // 2、每个成员都必须独立覆盖自己的来源，其他行业不能补齐漏注册的实现。
    for (const member of manifest.companies) {
      const adapters = new Map(Object.entries(companyAdapters(member, custom.get(member.key))));
      const sources = physicalSourceCatalog(member.catalog);
      const declared = new Set(sources.map(({ source }) => source.adapterKey));
      for (const key of adapters.keys())
        if (!declared.has(key)) throw new TypeError(`Undeclared adapter: ${key}`);
      for (const entry of sources) {
        const key = entry.source.adapterKey;
        const register = adapters.get(key);
        if (!register && entry.source.supportStatus !== 'blocked')
          throw new TypeError(`No adapter is registered for key: ${key}`);
        if (owners.has(key)) {
          // 2.a、标准工厂按相同参数生成独立闭包。专用实现才需要核对函数身份。
          if (!member.protocol && owners.get(key) !== register)
            throw new TypeError(`Conflicting adapter implementation: ${key}`);
          continue;
        }
        owners.set(key, register);
        if (register) registerSource(registry, register, entry, !!member.protocol);
      }
    }
  }
  // 3、按合并后的稳定目录顺序派生限流，各宿主独立持有运行状态。
  const rateLimits = new Map<string, FirstPartySourceSeed['source']['defaultRateLimit']>();
  for (const channel of directory.catalog)
    for (const source of channel.sources)
      rateLimits.set(source.adapterKey, source.defaultRateLimit);
  return { ...directory, packages: manifests, registry, rateLimits };
}
