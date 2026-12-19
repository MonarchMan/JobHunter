import type { CompanySourceMember } from '../industry-package.js';
import { completeCompanyChannels, type CompanyChannelLinks } from './channels.js';
import type { FirstPartySourceChannelSeed, SourceChannel, SourceSupportStatus } from '../types.js';

/** 公开门户已核实的分类、列表与详情路由；同一渠道可一次请求多个官方分类。 */
export interface BeisenPortalSource {
  readonly id: number;
  readonly channel: SourceChannel;
  readonly host: string;
  readonly route: string;
  readonly categories: readonly string[];
  readonly portalId: string;
  readonly entryPath?: string;
  readonly detailRouteByCategory?: Readonly<Record<string, string>>;
  readonly supportStatus?: SourceSupportStatus;
}

/** 目录保留租户协议参数供运行时装配，数据库中的可编辑配置仍为空对象。 */
export interface BeisenCompanyMember extends CompanySourceMember {
  readonly company: FirstPartySourceChannelSeed['company'];
  readonly portals: readonly BeisenPortalSource[];
}

/** 按显式分配且与声明顺序无关的编号，生成公司、渠道和物理来源的稳定身份。 */
export function defineBeisenCompany(input: {
  readonly id: number;
  readonly slug: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly industry?: string;
  readonly supportStatus?: SourceSupportStatus;
  readonly sources: readonly BeisenPortalSource[];
  readonly links?: CompanyChannelLinks;
}): BeisenCompanyMember {
  const company = {
    id: `018f0000-0000-7000-8000-${String(input.id).padStart(12, '0')}`,
    slug: input.slug,
    name: input.name,
    aliases: input.aliases,
    industry: input.industry ?? '新能源',
    sizeTag: 'other' as const,
  };
  const channelCodes = { intern: 1, campus: 2, social: 3 };
  return {
    key: company.slug,
    company,
    portals: input.sources,
    catalog: completeCompanyChannels(
      company,
      input.id,
      input.sources.map((portal) => {
        const slug = `${company.slug}-${portal.channel}`;
        const supportStatus = portal.supportStatus ?? input.supportStatus ?? 'experimental';
        return {
          company,
          channel: {
            id: `018f0000-0000-7000-8200-${String(input.id * 100 + channelCodes[portal.channel]).padStart(12, '0')}`,
            slug,
            type: portal.channel,
            enabledByDefault: true,
            supportNote: null,
          },
          sources: [
            {
              id: `018f0000-0000-7000-8000-${String(portal.id).padStart(12, '0')}`,
              slug,
              adapterKey: `${company.slug}.${portal.channel}`,
              recruitmentType: portal.channel === 'social' ? 'social' : 'campus',
              baseUrl: `https://${portal.host}${portal.entryPath ?? `/${portal.route}/jobs`}`,
              config: {},
              enabledByDefault: supportStatus === 'supported',
              supportStatus,
              supportNote: null,
              coverageRole: 'required',
              defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
            },
          ],
        };
      }),
      input.links,
    ),
  };
}
