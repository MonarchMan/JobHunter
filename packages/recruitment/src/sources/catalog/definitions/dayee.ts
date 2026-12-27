import type { CompanySourceMember } from '../industry-package.js';
import type { FirstPartySourceChannelSeed, SourceChannel } from '../types.js';
import { completeCompanyChannels, type CompanyChannelLinks } from './channels.js';
import type { DayeeSite } from './protocol.js';
import { catalogId, channelIdentity, companySeed, standardSource } from './identity.js';

export type { DayeeSite } from './protocol.js';

/** 大易固定页面模板；数字为官网接口的 recruitType，具体业务含义须按租户配置确认。 */
const routes = {
  1: { page: 'school', postType: 'campus' },
  2: { page: 'social', postType: 'society' },
  12: { page: 'interns', postType: 'intern' },
  13: { page: 'overseas', postType: 'overseas' },
} as const;

/** 每个物理分区声明稳定来源号；同一逻辑渠道的附加分区使用独立后缀。 */
interface DayeePartition {
  id: number;
  channel: SourceChannel;
  type: keyof typeof routes;
  suite: string;
  host?: string;
  suffix?: string;
  summaryFamily?: 'postTypeName';
  supported?: boolean;
}

/** 招聘主体及企业官网已经发布的招聘分区。 */
export interface DayeeCompany {
  id: number;
  slug: string;
  name: string;
  aliases: string[];
  industry: string;
  employer?: NonNullable<DayeeSite['employer']>;
  bodyLocation?: true;
  /** 同一租户的独立分区可能只有部分支持按职类查询。 */
  direction?: 'postTypeCode' | readonly SourceChannel[];
  partitions: DayeePartition[];
  links?: CompanyChannelLinks;
}

/** 从同一份纯声明派生官网地址和来源键，供目录与 Worker 共用。 */
function dayeeSource(
  company: DayeeCompany,
  part: DayeePartition,
): { slug: string; key: string; site: DayeeSite } {
  const site = routes[part.type];
  const url = new URL(
    `https://${part.host ?? 'wecruit.hotjob.cn'}/${part.suite}/pb/${site.page}.html`,
  );
  if (company.employer) url.searchParams.set('orgCode', company.employer.orgCode);
  const suffix = part.suffix ?? part.channel;
  return {
    slug: `${company.slug}-${suffix}`,
    key: `${company.slug}.${suffix}`,
    site: {
      entryUrl: url.href,
      type: part.type,
      postType: site.postType,
      ...(company.direction === 'postTypeCode' || company.direction?.includes(part.channel)
        ? { direction: 'postTypeCode' }
        : {}),
      ...(part.summaryFamily ? { summaryFamily: part.summaryFamily } : {}),
      ...(company.bodyLocation ? { bodyLocation: true } : {}),
      ...(company.employer ? { employer: company.employer } : {}),
    },
  };
}

/** 按官网逻辑渠道组合物理列表；未完成线上验收的来源保留实验状态。 */
export function createDayeeCompanyMember(input: DayeeCompany): CompanySourceMember {
  const company = companySeed(input.id, input);
  const catalog: FirstPartySourceChannelSeed[] = [];
  const sites: Record<string, DayeeSite> = {};
  for (const type of ['intern', 'campus', 'social'] as const) {
    const partitions = input.partitions.filter((partition) => partition.channel === type);
    if (!partitions.length) continue;
    catalog.push({
      company,
      channel: {
        ...channelIdentity(input.id, input.slug, type),
        enabledByDefault: true,
        supportNote: null,
      },
      sources: partitions.map((partition) => {
        const { key, slug, site } = dayeeSource(input, partition);
        // 同渠道的附加分区必须显式分配后缀，避免运行时站点被后一个分区覆盖。
        if (Object.hasOwn(sites, key)) throw new TypeError(`Duplicate adapter key: ${key}`);
        sites[key] = site;
        return standardSource(
          {
            id: catalogId(partition.id),
            slug,
            adapterKey: key,
            recruitmentType: type === 'social' ? 'social' : 'campus',
            baseUrl: site.entryUrl,
          },
          partition.supported ? 'supported' : 'experimental',
        );
      }),
    });
  }
  return {
    key: input.slug,
    protocol: { kind: 'dayee', sites },
    catalog: completeCompanyChannels(company, input.id, catalog, input.links),
  };
}
