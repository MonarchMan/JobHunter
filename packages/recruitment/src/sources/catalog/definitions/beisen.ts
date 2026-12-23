import type { CompanySourceMember } from '../industry-package.js';
import { completeCompanyChannels, type CompanyChannelLinks } from './channels.js';
import type {
  FirstPartyPhysicalSourceSeed,
  FirstPartySourceChannelSeed,
  SourceChannel,
  SourceSupportStatus,
} from '../types.js';
import type { BeisenPortalSource, CompanyProtocol } from './protocol.js';
import { catalogId, channelIdentity, companySeed, standardSource } from './identity.js';

export type { BeisenPortalSource } from './protocol.js';

/** 目录保留租户协议参数供运行时装配，数据库中的可编辑配置仍为空对象。 */
export interface BeisenCompanyMember extends CompanySourceMember {
  readonly company: FirstPartySourceChannelSeed['company'];
  readonly protocol: Extract<CompanyProtocol, { kind: 'beisen' }>;
}

/** 同一北森栏目可含多个类别；物理身份与官网路径均由该栏目的声明生成。 */
export function beisenSource(
  company: string,
  portal: BeisenPortalSource,
): Pick<FirstPartyPhysicalSourceSeed, 'id' | 'adapterKey' | 'baseUrl'> {
  return {
    id: catalogId(portal.id),
    adapterKey: `${company}.${portal.channel}`,
    baseUrl: `https://${portal.host}${portal.entryPath ?? `/${portal.route}/jobs`}`,
  };
}

/** 按显式分配且与声明顺序无关的编号，生成公司、渠道和物理来源的稳定身份。 */
export function defineBeisenCompany(input: {
  readonly id: number;
  readonly slug: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly industry: string;
  readonly supportStatus?: SourceSupportStatus;
  readonly direction?: 'ClassificationOne' | readonly SourceChannel[];
  readonly sources: readonly BeisenPortalSource[];
  readonly links?: CompanyChannelLinks;
}): BeisenCompanyMember {
  const company = companySeed(input.id, input);
  return {
    key: company.slug,
    company,
    protocol: {
      kind: 'beisen',
      portals: input.sources.map((portal) =>
        input.direction !== 'ClassificationOne' && input.direction?.includes(portal.channel)
          ? { ...portal, direction: 'ClassificationOne' as const }
          : portal,
      ),
      ...(input.direction === 'ClassificationOne' ? { direction: input.direction } : {}),
    },
    catalog: completeCompanyChannels(
      company,
      input.id,
      input.sources.map((portal) => {
        const identity = channelIdentity(input.id, company.slug, portal.channel);
        const { id, adapterKey, baseUrl } = beisenSource(company.slug, portal);
        const supportStatus = portal.supportStatus ?? input.supportStatus ?? 'experimental';
        return {
          company,
          channel: {
            ...identity,
            enabledByDefault: true,
            supportNote: null,
          },
          sources: [
            standardSource(
              {
                id,
                slug: identity.slug,
                adapterKey,
                recruitmentType: portal.channel === 'social' ? 'social' : 'campus',
                baseUrl,
              },
              supportStatus,
            ),
          ],
        };
      }),
      input.links,
    ),
  };
}
