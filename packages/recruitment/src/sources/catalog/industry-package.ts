import type { FirstPartySourceChannelSeed, FirstPartySourceSeed } from './types.js';

/** 公司插件的纯目录入口；同一公司只声明一次稳定身份。 */
export interface CompanySourcePlugin {
  readonly key: string;
  readonly catalog: readonly FirstPartySourceChannelSeed[];
}
/** 行业仅组合公司插件，不加载采集实现；行业名称可重复。 */
export interface IndustrySourcePackage {
  readonly key: string;
  readonly industry: string;
  readonly companies: readonly CompanySourcePlugin[];
}
/** 校验并按宿主顺序组合行业目录，拒绝会覆盖持久化身份的重复记录。 */
export function composeIndustryCatalog(
  packages: readonly IndustrySourcePackage[],
): readonly FirstPartySourceChannelSeed[] {
  const identities = new Map<string, Set<string>>();
  const unique = (kind: string, value: string): void => {
    const values = identities.get(kind) ?? new Set<string>();
    if (!value.trim() || value !== value.trim() || values.has(value))
      throw new TypeError(`Duplicate or empty ${kind}: ${value}`);
    values.add(value);
    identities.set(kind, values);
  };
  const catalog: FirstPartySourceChannelSeed[] = [];
  // 1、身份在整体组合中校验；行业标签不限制公司的业务分类。
  for (const sourcePackage of packages) {
    unique('industry package key', sourcePackage.key);
    if (!sourcePackage.industry.trim())
      throw new TypeError(`Empty industry name: ${sourcePackage.key}`);
    for (const plugin of sourcePackage.companies) {
      unique('company plugin key', plugin.key);
      const company = plugin.catalog[0]?.company;
      if (plugin.key !== company?.slug)
        throw new TypeError(`Invalid company plugin: ${plugin.key}`);
      unique('company slug', company.slug);
      unique('company ID', company.id);
      const channels = new Set<string>();
      for (const entry of plugin.catalog) {
        if (JSON.stringify(entry.company) !== JSON.stringify(company))
          throw new TypeError(`Inconsistent company identity: ${plugin.key}`);
        unique('channel ID', entry.channel.id);
        unique('channel slug', entry.channel.slug);
        if (channels.has(entry.channel.type))
          throw new TypeError(`Duplicate company channel: ${plugin.key}/${entry.channel.type}`);
        channels.add(entry.channel.type);
        for (const source of entry.sources) {
          unique('source ID', source.id);
          unique('source slug', source.slug);
          unique('adapter key', source.adapterKey);
          if (source.supportStatus === 'blocked' && source.enabledByDefault)
            throw new TypeError(`Blocked source enabled: ${source.adapterKey}`);
        }
        catalog.push(entry);
      }
    }
  }
  return catalog;
}
/** 物理来源由唯一的渠道目录派生，顺序为公司、渠道、来源。 */
export function physicalSourceCatalog(
  catalog: readonly FirstPartySourceChannelSeed[],
): readonly FirstPartySourceSeed[] {
  return catalog.flatMap(({ company, channel, sources }) =>
    sources.map((source) => ({ company, channel, source })),
  );
}
