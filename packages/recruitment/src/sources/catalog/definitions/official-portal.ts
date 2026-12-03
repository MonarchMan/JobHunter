import type { CompanySourceMember } from '../industry-package.js';
import { completeCompanyChannels } from './channels.js';
import type { ChannelLinks } from '../channel-link.js';
import type {
  FirstPartyPhysicalSourceSeed,
  FirstPartySourceChannelSeed,
  SourceChannel,
} from '../types.js';

/** 每个独立官网列表对应一个稳定来源；混合列表的职位类型由官网逐条返回。 */
export interface OfficialPortal {
  readonly sourceId: number;
  readonly channel: SourceChannel;
  readonly url: string;
  readonly recruitmentType: FirstPartyPhysicalSourceSeed['recruitmentType'];
  /** 同渠道多个官网分区使用各自稳定键。 */
  readonly partition?: string;
  /** 经真实 Worker 全链路验收的物理来源才默认启用。 */
  readonly supported?: boolean;
}

/** 用显式编号生成稳定目录标识，新增渠道或变更列表顺序都不影响既有来源。 */
export function defineOfficialPortalCompany(input: {
  readonly companyId: number;
  readonly slug: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly industry: string;
  readonly portals: readonly OfficialPortal[];
  readonly links?: Readonly<Partial<Record<SourceChannel, ChannelLinks>>>;
  /** 有官方入口但仅展示公告或访问验证时，保留渠道说明且不调度。 */
  readonly unavailable?: Readonly<Partial<Record<SourceChannel, string>>>;
}): CompanySourceMember {
  const company: FirstPartySourceChannelSeed['company'] = {
    id: `018f0000-0000-7000-8000-${String(input.companyId).padStart(12, '0')}`,
    slug: input.slug,
    name: input.name,
    aliases: input.aliases,
    industry: input.industry,
    sizeTag: 'other',
  };
  const suffix = { intern: 1, campus: 2, social: 3 };
  return {
    key: company.slug,
    catalog: completeCompanyChannels(
      company,
      input.companyId,
      [
        ...new Set([
          ...input.portals.map((portal) => portal.channel),
          ...(['intern', 'campus', 'social'] as const).filter(
            (channel) => input.unavailable?.[channel] ?? input.links?.[channel],
          ),
        ]),
      ].map((channel) => {
        const slug = `${company.slug}-${channel}`;
        return {
          company,
          channel: {
            id: `018f0000-0000-7000-8200-${String(input.companyId * 100 + suffix[channel]).padStart(12, '0')}`,
            slug,
            type: channel,
            ...(input.links?.[channel] ? { links: input.links[channel] } : {}),
            enabledByDefault:
              !input.unavailable?.[channel] && input.portals.some((p) => p.channel === channel),
            supportNote: input.unavailable?.[channel] ?? null,
          },
          sources: input.portals
            .filter((portal) => portal.channel === channel)
            .map((portal) => ({
              id: `018f0000-0000-7000-8000-${String(portal.sourceId).padStart(12, '0')}`,
              slug: portal.partition ? `${slug}-${portal.partition}` : slug,
              adapterKey: [company.slug, channel, portal.partition].filter(Boolean).join('.'),
              recruitmentType: portal.recruitmentType,
              baseUrl: portal.url,
              config: {},
              enabledByDefault: portal.supported === true,
              supportStatus: portal.supported ? 'supported' : 'experimental',
              supportNote: null,
              coverageRole: 'required',
              defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
            })),
        };
      }),
    ),
  };
}
