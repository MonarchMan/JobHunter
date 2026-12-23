import { isDeepStrictEqual } from 'node:util';
import {
  composeJobDirections,
  type IndustryDirections,
  type JobDirection,
} from '../../domain/job/directions.js';
import { isChannelLink } from './channel-link.js';
import { withOfficialSyncPageSize } from './official-page-size.js';
import { sourceProtocolSettings, type CompanyProtocol } from './definitions/protocol.js';
import type { ExtensionPresentation } from '../../contracts/extensions.js';
import type {
  FirstPartyPhysicalSourceSeed,
  FirstPartySourceChannelSeed,
  FirstPartySourceSeed,
} from './types.js';

/** 行业中的公司成员；其他行业可复用全部或部分渠道与来源。 */
export interface CompanySourceMember {
  readonly key: string;
  /** 未指定标准协议的公司由静态专用实现提供适配器。 */
  readonly protocol?: CompanyProtocol;
  readonly catalog: readonly FirstPartySourceChannelSeed[];
}
/** 官网行业插件的纯清单；名称用于展示，稳定键标识行业。 */
export interface IndustrySourcePackage extends IndustryDirections {
  readonly version: string;
  readonly extension?: ExtensionPresentation;
  /** 缺少用户偏好时采用的开关状态，未声明的行业默认启用。 */
  readonly enabledByDefault?: boolean;
  readonly industry: string;
  readonly companies: readonly CompanySourceMember[];
}
/** 行业归属与去重后的官网渠道是两种视图，不用公司分类字段推断归属。 */
export interface IndustryDirectory {
  readonly jobDirections: readonly JobDirection[];
  readonly companyIdsByIndustry: ReadonlyMap<string, readonly string[]>;
  readonly catalog: readonly FirstPartySourceChannelSeed[];
}

/** 单个声明范围内禁止空键、重复键；跨行业的等价声明另行校验。 */
function unique(keys: Set<string>, kind: string, key: string): void {
  if (!key.trim() || key.trim() !== key || keys.has(key))
    throw new TypeError(`Duplicate or empty ${kind}: ${key}`);
  keys.add(key);
}

/** 一个稳定键只能指向一个值；配置对象属性顺序不参与比较。 */
function claim<T>(index: Map<string, T>, kind: string, key: string, value: T): void {
  if (
    !key.trim() ||
    key.trim() !== key ||
    (index.has(key) && !isDeepStrictEqual(index.get(key), value))
  )
    throw new TypeError(`Conflicting or empty ${kind}: ${key}`);
  index.set(key, value);
}

/** 组合行业归属和来源并集，先验身份冲突，成功后才向宿主暴露完整目录。 */
export function composeIndustryDirectory(
  packages: readonly IndustrySourcePackage[],
): IndustryDirectory {
  const packageKeys = new Set<string>();
  const companyIdsByIndustry = new Map<string, string[]>();
  const companies = new Map<string, FirstPartySourceChannelSeed['company']>();
  const companySlugs = new Map<string, string>();
  const channelSlugs = new Map<string, string>();
  const channelTypes = new Map<string, string>();
  const sourceSlugs = new Map<string, string>();
  const adapterKeys = new Map<string, string>();
  const protocolSettings = new Map<string, unknown>();
  const channels = new Map<
    string,
    {
      company: FirstPartySourceChannelSeed['company'];
      channel: FirstPartySourceChannelSeed['channel'];
      sources: FirstPartyPhysicalSourceSeed[];
    }
  >();
  const sources = new Map<string, { channelId: string; source: FirstPartyPhysicalSourceSeed }>();

  // 1、按包键组合，保留包内声明顺序，也保留不含公司的行业。
  for (const pack of packages.toSorted((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))) {
    unique(packageKeys, 'industry package key', pack.key);
    if (!pack.industry.trim()) throw new TypeError(`Empty industry name: ${pack.key}`);
    const memberKeys = new Set<string>();
    const memberIds: string[] = [];
    companyIdsByIndustry.set(pack.key, memberIds);
    for (const member of pack.companies) {
      unique(memberKeys, 'company member key', member.key);
      const company = member.catalog[0]?.company;
      if (member.key !== company?.slug)
        throw new TypeError(`Invalid company member: ${member.key}`);
      claim(companies, 'company ID', company.id, company);
      claim(companySlugs, 'company slug', company.slug, company.id);
      memberIds.push(company.id);
      const localChannels = new Set<string>();
      for (const entry of member.catalog) {
        // 2、渠道归属必须一致；同行业的重复声明不能借跨行业合并规避校验。
        if (!isDeepStrictEqual(company, entry.company))
          throw new TypeError(`Inconsistent company identity: ${member.key}`);
        const { channel } = entry;
        for (const [key, link] of Object.entries(channel.links ?? {})) {
          if (!isChannelLink(link))
            throw new TypeError(`Invalid channel link: ${channel.slug}/${key}`);
        }
        unique(localChannels, 'company channel', channel.type);
        claim(channelSlugs, 'channel slug', channel.slug, channel.id);
        claim(
          channelTypes,
          'company channel',
          JSON.stringify([company.id, channel.type]),
          channel.id,
        );
        const previous = channels.get(channel.id);
        if (
          !channel.id.trim() ||
          channel.id.trim() !== channel.id ||
          (previous &&
            (previous.company.id !== company.id || !isDeepStrictEqual(channel, previous.channel)))
        )
          throw new TypeError(`Conflicting or empty channel ID: ${channel.id}`);
        const merged = previous ?? { company, channel, sources: [] };
        channels.set(channel.id, merged);
        const localSources = new Set<string>();
        for (const source of entry.sources) {
          // 3、仅合并同父渠道且配置一致的物理来源，独有入口加入该渠道。
          unique(localSources, 'source ID', source.id);
          const shared = sources.has(source.id);
          claim(sources, 'source ID', source.id, { channelId: channel.id, source });
          claim(sourceSlugs, 'source slug', source.slug, source.id);
          claim(adapterKeys, 'adapter key', source.adapterKey, source.id);
          claim(
            protocolSettings,
            'source protocol',
            source.adapterKey,
            sourceProtocolSettings(member.protocol, channel.type, source),
          );
          const url = URL.parse(source.baseUrl);
          if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password)
            throw new TypeError(`Invalid source entry URL: ${source.adapterKey}`);
          if (source.supportStatus === 'blocked' && source.enabledByDefault)
            throw new TypeError(`Blocked source enabled: ${source.adapterKey}`);
          if (!shared) {
            const config = withOfficialSyncPageSize(source.adapterKey, source.config);
            merged.sources.push(config === source.config ? source : { ...source, config });
          }
        }
      }
    }
  }
  return {
    companyIdsByIndustry,
    catalog: [...channels.values()],
    jobDirections: composeJobDirections(packages),
  };
}

/** 只需播种或枚举来源的宿主使用唯一渠道视图。 */
export function composeIndustryCatalog(
  packages: readonly IndustrySourcePackage[],
): readonly FirstPartySourceChannelSeed[] {
  return composeIndustryDirectory(packages).catalog;
}
/** 从合并后的渠道派生物理来源，供播种、调度和限流共用。 */
export function physicalSourceCatalog(
  catalog: readonly FirstPartySourceChannelSeed[],
): readonly FirstPartySourceSeed[] {
  return catalog.flatMap(({ company, channel, sources }) =>
    sources.map((source) => ({ company, channel, source })),
  );
}
