import type { CompanySourceMember } from '../industry-package.js';
import type { FirstPartySourceChannelSeed, SourceChannel } from '../types.js';
import { completeCompanyChannels, type CompanyChannelLinks } from './channels.js';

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
  supported?: boolean;
}

/** 招聘主体及企业官网已经发布的招聘分区。 */
export interface DayeeCompany {
  id: number;
  slug: string;
  name: string;
  aliases: string[];
  industry?: string;
  employer?: { orgCode: string; name: string; includeDescendants?: true };
  partitions: DayeePartition[];
  links?: CompanyChannelLinks;
}

/** 用于职位列表和详情核对的单个租户分区。 */
export interface DayeeSite {
  entryUrl: string;
  type: number;
  postType: string;
  employer?: NonNullable<DayeeCompany['employer']>;
}

/** 从同一份纯声明派生官网地址和来源键，供目录与 Worker 共用。 */
export function dayeeSource(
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
      ...(company.employer ? { employer: company.employer } : {}),
    },
  };
}

/** 按官网逻辑渠道组合物理列表；未完成线上验收的来源保留实验状态。 */
export function createDayeeCompanyMember(input: DayeeCompany): CompanySourceMember {
  const company = {
    id: `018f0000-0000-7000-8000-${String(input.id).padStart(12, '0')}`,
    slug: input.slug,
    name: input.name,
    aliases: input.aliases,
    industry: input.industry ?? '新能源',
    sizeTag: 'other' as const,
  };
  const catalog: FirstPartySourceChannelSeed[] = [];
  const numbers = { intern: '01', campus: '02', social: '03' };
  for (const type of ['intern', 'campus', 'social'] as const) {
    const partitions = input.partitions.filter((partition) => partition.channel === type);
    if (!partitions.length) continue;
    catalog.push({
      company,
      channel: {
        id: `018f0000-0000-7000-8200-${String(input.id).padStart(10, '0')}${numbers[type]}`,
        slug: `${input.slug}-${type}`,
        type,
        enabledByDefault: true,
        supportNote: null,
      },
      sources: partitions.map((partition) => {
        const { key, slug, site } = dayeeSource(input, partition);
        return {
          id: `018f0000-0000-7000-8000-${String(partition.id).padStart(12, '0')}`,
          slug,
          adapterKey: key,
          recruitmentType: type === 'social' ? 'social' : 'campus',
          baseUrl: site.entryUrl,
          config: {},
          enabledByDefault: partition.supported === true,
          supportStatus: partition.supported ? 'supported' : 'experimental',
          supportNote: null,
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        };
      }),
    });
  }
  return {
    key: input.slug,
    catalog: completeCompanyChannels(company, input.id, catalog, input.links),
  };
}
