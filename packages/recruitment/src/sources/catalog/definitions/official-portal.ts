import type { CompanySourceMember } from '../industry-package.js';
import type { PortalProtocol } from './protocol.js';
import { catalogId, channelIdentity, companySeed, standardSource } from './identity.js';
import { completeCompanyChannels, type CompanyChannelLinks } from './channels.js';
import type { FirstPartyPhysicalSourceSeed, SourceChannel } from '../types.js';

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
  readonly protocol?: PortalProtocol;
  readonly portals: readonly OfficialPortal[];
  readonly links?: CompanyChannelLinks;
  /** 有官方入口但仅展示公告或访问验证时，保留渠道说明且不调度。 */
  readonly unavailable?: Readonly<Partial<Record<SourceChannel, string>>>;
}): CompanySourceMember {
  const company = companySeed(input.companyId, input);
  return {
    key: company.slug,
    ...(input.protocol ? { protocol: input.protocol } : {}),
    catalog: completeCompanyChannels(
      company,
      input.companyId,
      [
        ...new Set([
          ...input.portals.map((portal) => portal.channel),
          ...(['intern', 'campus', 'social'] as const).filter(
            (channel) => input.unavailable?.[channel],
          ),
        ]),
      ].map((channel) => {
        const identity = channelIdentity(input.companyId, company.slug, channel);
        const portals = input.portals.filter((portal) => portal.channel === channel);
        return {
          company,
          channel: {
            ...identity,
            enabledByDefault: !input.unavailable?.[channel] && portals.length > 0,
            supportNote: input.unavailable?.[channel] ?? null,
          },
          sources: portals.map((portal) =>
            standardSource(
              {
                id: catalogId(portal.sourceId),
                slug: portal.partition ? `${identity.slug}-${portal.partition}` : identity.slug,
                adapterKey: [company.slug, channel, portal.partition].filter(Boolean).join('.'),
                recruitmentType: portal.recruitmentType,
                baseUrl: portal.url,
              },
              portal.supported ? 'supported' : 'experimental',
            ),
          ),
        };
      }),
      input.links,
    ),
  };
}
