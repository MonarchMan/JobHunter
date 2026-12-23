import { z } from 'zod';
import { mokaPageSize } from '../../catalog/official-page-size.js';
import {
  SourceError,
  type AdapterRegistry,
  type SourcePageCollectionPage,
  type SourcePageCollectionRequest,
  type SourceRequestContext,
} from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import type { SourceChannel } from '../../catalog/types.js';
import type { InlineJobFields } from '../paged-json/adapter.js';
import {
  createRequiredJsonAdapter,
  parsePublic,
  type RequiredJsonConfig,
} from '../required-json/adapter.js';
import { isMokaPlaceholder } from './placeholder.js';

/** 官网详情在默认语言下返回的可见字段。 */
const detailSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  hasEmbeddedBody: z.boolean().optional(),
  metadata: z.record(z.string(), z.string()),
  headerLocations: z.array(z.string()),
  headerFields: z.array(z.string()),
});

/** 官网页面原文中的空值使用空字段保存。 */
function optionalField(value: string | undefined): string | null {
  return value && value !== '-' ? value : null;
}

/** 普通详情与列表回查共用字段解释，优先使用官方标签，并排除标题栏中的招聘人数。 */
export function parseMokaDetail(
  records: unknown,
  url: string,
  category: 'social' | 'internship' | 'campus',
  expectedEmployer?: string,
  firstHeaderIsLocation = false,
): InlineJobFields {
  const [detail] = parsePublic(z.tuple([detailSchema]), records);
  const meta = detail.metadata;
  if (
    expectedEmployer &&
    meta['所属部门'] !== expectedEmployer &&
    !detail.headerFields.includes(expectedEmployer)
  )
    throw new SourceError(
      'parse_changed',
      'Moka detail employer differs from the requested company.',
    );
  // 远景等集团门户的同一标题栏只展示「主体 | 地点」。两段均存在时才取第二段。
  const employerLocation =
    expectedEmployer &&
    detail.headerFields.length === 2 &&
    detail.headerFields[0] === expectedEmployer
      ? detail.headerFields[1]
      : undefined;
  const firstHeader = detail.headerFields[0];
  const headerLocation =
    firstHeaderIsLocation && firstHeader && !/^\d+$/u.test(firstHeader)
      ? optionalField(firstHeader)
      : null;
  const location =
    optionalField(meta['工作地点']) ??
    optionalField(meta['工作城市']) ??
    optionalField(meta['城市']) ??
    employerLocation ??
    headerLocation;
  return {
    externalJobId: detail.id,
    title: detail.title,
    description: detail.description,
    ...(isMokaPlaceholder(detail.description) && detail.hasEmbeddedBody !== undefined
      ? { sourcePrivateJson: { hasEmbeddedBody: detail.hasEmbeddedBody } }
      : {}),
    detailUrl: url,
    department: expectedEmployer ?? optionalField(meta['所属部门']),
    educationText: optionalField(meta['学历要求']) ?? optionalField(meta['学历']),
    employmentType: optionalField(meta['职位性质']),
    locations: location?.split(/[、；;\s]+/u).filter(Boolean) ?? detail.headerLocations,
    recruitmentCategory: meta['职位性质'] === '实习' ? 'internship' : category,
    taxonomyText: optionalField(meta['职能类型']) ?? optionalField(meta['职类']),
    provenance: {
      description: '官网职位描述',
      recruitmentCategory: '官网招聘入口及职位性质',
      locations: '官网工作地点',
    },
  };
}

/** 经宿主限频读取单个官方 Moka 页面；列表、详情和空正文核实共用同一边界。 */
export async function collectMokaPage(
  context: SourceRequestContext<RequiredJsonConfig>,
  key: string,
  hosts: readonly string[],
  url: string,
  expandedCards?: SourcePageCollectionRequest['mokaExpandedCards'],
): Promise<SourcePageCollectionPage> {
  if (!context.page?.collect)
    throw new SourceError('access_blocked', 'Moka public pages require an anonymous browser.');
  const value = await context.page.collect({
    sourceKey: key,
    requestId: context.requestId,
    allowedHosts: hosts,
    url,
    timeoutMs: Math.max(context.timeoutMs, 30_000),
    maximumPages: 1,
    maximumResponseBytes: 2 * 1024 * 1024,
    responseShape: 'moka-public-page',
    ...(expandedCards ? { mokaExpandedCards: expandedCards } : {}),
    listEndpointPath: '/api/outer/ats-apply/website/jobs/v2',
    signal: context.signal,
  });
  const page = value.pages[0];
  if (value.coverage !== 'complete' || value.pages.length !== 1 || !page)
    throw new SourceError('parse_changed', 'Moka public page content was incomplete.');
  // 同域名有不同租户和招聘项目，空页也必须与请求的分区、筛选和页码相符。
  if (page.url !== url)
    throw new SourceError('parse_changed', 'Moka public page differs from the requested portal.');
  return page;
}

/** 标题栏分流须显式提供判定规则，正文核验模式则沿用已确认的门户性质。 */
type MokaCards =
  | { readonly mode: 'verify-body' }
  | {
      readonly mode: 'headers';
      readonly category: (card: unknown, expectedUrl: string) => 'internship' | 'campus' | 'social';
    };

/** Moka 仅通过普通浏览器查看公开职位列表及正文，交由宿主管理访问间隔与页面生命周期。 */
export function createMokaAdapter(
  company: { slug: string; name: string },
  key: string,
  channel: SourceChannel,
  entry: string,
  expectedEmployer?: string,
  firstHeaderIsLocation = false,
  cards?: MokaCards,
): ReturnType<typeof createRequiredJsonAdapter> {
  const site = new URL(entry);
  const hosts = [site.hostname];
  const base = site.origin + site.pathname;
  const detailUrl = (id: string): string => `${base}#/job/${z.uuid().parse(id)}`;
  const category = channel === 'intern' ? 'internship' : channel;
  const adapter = createRequiredJsonAdapter({
    company,
    key,
    channel,
    entryUrl: entry,
    hosts,
    pageSize: mokaPageSize,
    detailCategory: true,
    allowEmptyList: true,
    detailUrl,
    async readPage(context, number) {
      // 保留官网入口声明的筛选参数，再设置页码；页码必须由界面再次确认。
      const params = new URLSearchParams(site.hash.split('?')[1]);
      params.set('page', String(number));
      params.set('pageSize', String(mokaPageSize));
      const page = await collectMokaPage(
        context,
        key,
        hosts,
        `${base}#/jobs?${params}`,
        cards?.mode,
      );
      if (page.page !== number || page.hasNext === undefined)
        throw new SourceError('parse_changed', 'Moka page identity changed.');
      return {
        total: page.total,
        hasNext: page.hasNext,
        records: page.records.map((row) => {
          const id = parsePublic(z.uuid(), row.id);
          // 分流前核对所有卡片，避免整页误入另一租户后因无目标性质而被判定为空。
          return {
            id,
            category:
              cards?.mode === 'headers'
                ? cards.category(row.expandedCard, detailUrl(id))
                : category,
            ...(row.expandedCard ? { expandedCard: row.expandedCard } : {}),
          };
        }),
      };
    },
    async readDetail(context, id) {
      const url = detailUrl(id);
      const page = await collectMokaPage(
        context,
        key,
        hosts,
        url,
        cards?.mode === 'verify-body' ? cards.mode : undefined,
      );
      return parseMokaDetail(page.records, url, category, expectedEmployer, firstHeaderIsLocation);
    },
  });
  return {
    ...adapter,
    metadata: {
      ...adapter.metadata,
      capabilities: { ...adapter.metadata.capabilities, transport: 'browser' as const },
    },
    async normalize(input, context) {
      const normalized = await adapter.normalize(input, context);
      if (!isMokaPlaceholder(normalized.job.description)) return normalized;
      // 旧详情缓存只有可见文字，整段占位词不能作为有效正文；新采详情另保留媒体检查结果。
      if (input.detail?.sourcePrivateJson?.hasEmbeddedBody === true)
        throw new SourceError(
          'parse_changed',
          'Moka job description contains embedded content without usable text.',
        );
      return { ...normalized, missingOfficialBody: true };
    },
  };
}

/** 每个租户的门户地址和稳定键统由纯目录提供，不注册任何投递操作。 */
export function createMokaCompanyRuntime(
  member: CompanySourceMember,
  expectedEmployer?: string,
): CompanySourceRuntime {
  return {
    member,
    adapters: Object.fromEntries(
      member.catalog.flatMap(({ company, channel, sources }) =>
        sources.map((source) => [
          source.adapterKey,
          (registry: AdapterRegistry) => {
            const adapter = createMokaAdapter(
              { slug: company.slug, name: company.name },
              source.adapterKey,
              channel.type,
              source.baseUrl,
              expectedEmployer,
            );
            registry.register({
              ...adapter,
              metadata: { ...adapter.metadata, recruitmentType: source.recruitmentType },
            });
          },
        ]),
      ),
    ),
  };
}
