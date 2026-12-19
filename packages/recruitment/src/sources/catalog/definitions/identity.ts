import type {
  FirstPartyPhysicalSourceSeed,
  FirstPartySourceChannelSeed,
  SourceChannel,
} from '../types.js';

/** 公司与来源沿用各自表中的显式编号，不从清单顺序推算身份。 */
export function catalogId(id: number): string {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 999_999_999_999)
    throw new TypeError(`Invalid catalog number: ${String(id)}`);
  return `018f0000-0000-7000-8000-${String(id).padStart(12, '0')}`;
}

/** 标准企业的行业由企业声明提供，明确区分行业标签和多行业归属。 */
export function companySeed(
  id: number,
  input: { slug: string; name: string; aliases: readonly string[]; industry: string },
): FirstPartySourceChannelSeed['company'] {
  return {
    id: catalogId(id),
    slug: input.slug,
    name: input.name,
    aliases: input.aliases,
    industry: input.industry,
    sizeTag: 'other',
  };
}

/** 预留的空渠道与实际开通的渠道使用相同编号，增删其他分区不改变身份。 */
export function channelIdentity(
  companyId: number,
  slug: string,
  type: SourceChannel,
): Pick<FirstPartySourceChannelSeed['channel'], 'id' | 'slug' | 'type'> {
  const suffix = { intern: 1, campus: 2, social: 3 };
  const id = companyId * 100 + suffix[type];
  if (!Number.isSafeInteger(id) || id <= 0 || id > 999_999_999_999)
    throw new TypeError(`Invalid channel number: ${slug}.${type}`);
  return {
    id: `018f0000-0000-7000-8200-${String(id).padStart(12, '0')}`,
    slug: `${slug}-${type}`,
    type,
  };
}

/** 标准来源沿用每秒一次的配额，只有已验收的分区默认启用。 */
export function standardSource(
  source: Pick<
    FirstPartyPhysicalSourceSeed,
    'id' | 'slug' | 'adapterKey' | 'recruitmentType' | 'baseUrl'
  >,
  supportStatus: FirstPartyPhysicalSourceSeed['supportStatus'],
): FirstPartyPhysicalSourceSeed {
  return {
    ...source,
    config: {},
    enabledByDefault: supportStatus === 'supported',
    supportStatus,
    supportNote: null,
    coverageRole: 'required',
    defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
  };
}
