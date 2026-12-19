import { z } from 'zod';
import { SourceError, type AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import { domesticLocationTerms } from '../../../domain/job/domestic-locations.js';
import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import type { FirstPartyPhysicalSourceSeed, SourceChannel } from '../../catalog/types.js';
import { parsePublic } from '../required-json/adapter.js';
import { isMokaPlaceholder } from './placeholder.js';
import { createMokaAdapter } from './runtime.js';

/** 只接收已核实的展开区域及列表标题栏。折叠预览不参与正文解析。 */
const cardSchema = z.object({
  headers: z.array(z.string().trim()),
  title: z.string().trim().nullable(),
  url: z.url(),
  description: z.string().trim().nullable(),
});
const summarySchema = z.object({ id: z.uuid(), expandedCard: cardSchema });

/** 个别官网使用独立的岗位类别栏目，且明确接受实习、全职同时投递。 */
export type MokaEmployment = (card: z.infer<typeof cardSchema>) => '实习' | '正式' | '兼收';

/** 智谱的筛选器写作「其他」，卡片实际使用「其它」，两者均沿用已核实门户的招聘类别。 */
const employmentTypes = new Set(['实习', '全职', '兼职', '其他', '其它']);
const truncatedLocations = /等\d+个地点$/u;

/** 仅识别标题栏独立的职位性质，避免按职位名猜测。字段消失时禁止误判整批为空。 */
const employmentFromHeaders: MokaEmployment = ({ headers }) => {
  if (headers.includes('实习')) return '实习';
  if (headers.some((field) => employmentTypes.has(field))) return '正式';
  throw new SourceError('parse_changed', 'Moka card employment type is missing.');
};

/** 只有标题栏末段可充当地点。官网有时只列省名，须整项命中，避免把部门当成城市。 */
function cardLocations(headers: string[]): string[] {
  const last = headers.at(-1)?.replace(truncatedLocations, '').trim();
  if (!last) return [];
  if (
    !domesticLocationTerms.includes(last) &&
    !/(?:[市州县区省]|美国|新加坡|中国香港|海外|^中国|^全国)$/u.test(last)
  )
    return [];
  return last.split(/[、；;\s]+/u).filter(Boolean);
}

/** 仅接受单独标注的工作地，保留国内外并列地点供地域规则判定。 */
function labeledLocations(description: string): string[] {
  const field =
    /^[ \t]*(?:(?:工作地点?|实习地点|Base)[：:][ \t]*|【(?:工作地点?|实习地点)】\s*)([^\r\n]+)/imu.exec(
      description,
    )?.[1];
  if (!field) {
    // 中控等门户将任职地点写在正文末尾。只取首个非空行，禁止跨过职责标题查找城市。
    const address = /^[ \t]*(?:任职地点[：:]|【任职地点】)\s*([^\r\n]+)/mu
      .exec(description)?.[1]
      ?.trim();
    if (!address) return [];
    const city = /^(\p{Script=Han}{2,8}?)市(?:\p{Script=Han}{1,8}[区县])?$/u.exec(address)?.[1];
    return domesticLocationTerms.includes(city ?? address) ? [address] : [];
  }
  return field
    .replace(/（[^（）]*优先）|[，,]根据项目需要.*出差.*$|\s+线下办公$/gu, '')
    .split(/\s*(?:[、；;，,/／]|\s+·\s+)\s*/u)
    .map((part) => part.trim())
    .filter((part) => part && !/^[-—]+$/u.test(part));
}

/** 按已核实的招聘入口和职位性质分流。缺字段或展开正文不完整时回查独立详情。 */
export function createMokaCardAdapter(
  company: { slug: string; name: string },
  channel: SourceChannel,
  source: Pick<FirstPartyPhysicalSourceSeed, 'adapterKey' | 'baseUrl' | 'recruitmentType'>,
  employment: MokaEmployment = employmentFromHeaders,
  employer?: string,
): ReturnType<typeof createMokaAdapter> {
  const portal = source.recruitmentType;
  if (portal === 'mixed' || (channel !== 'intern' && channel !== portal))
    throw new SourceError('invalid_config', 'Moka portal and recruitment channel disagree.');
  const category = channel === 'intern' ? 'internship' : channel;
  const base = createMokaAdapter(
    company,
    source.adapterKey,
    channel,
    source.baseUrl,
    employer,
    false,
    {
      mode: 'headers',
      category(raw, expectedUrl) {
        const card = parsePublic(cardSchema, raw);
        if (card.url !== expectedUrl)
          throw new SourceError('parse_changed', 'Moka card belongs to another job or portal.');
        // 集团的展开卡片必须明示招聘主体。只有摘要的门户另在详情中核对。
        if (employer && card.description && !card.headers.includes(employer))
          throw new SourceError('parse_changed', 'Moka card employer differs from the company.');
        const nature = employment(card);
        return nature === '兼收' ? category : nature === '实习' ? 'internship' : portal;
      },
    },
  );
  const readDetail = base.fetchDetail;
  if (!readDetail) throw new SourceError('invalid_config', 'Moka detail reader missing.');
  return {
    ...base,
    metadata: { ...base.metadata, recruitmentType: portal },
    async fetchDetail(job, context) {
      // 1、卡片必须与当前官网 UUID 和分区链接同时一致。
      const { id, expandedCard: card } = parsePublic(summarySchema, job.raw);
      if (id !== job.externalJobId || card.url !== job.sourceUrl)
        throw new SourceError('parse_changed', 'Moka card identity changed.');
      // 2、缺少正文或地点被折叠时回查独立详情。官网仍折叠时只保留确实列出的地点。
      const locations = cardLocations(card.headers);
      if (
        !card.title ||
        !card.description ||
        isMokaPlaceholder(card.description) ||
        /^(?:待定|待完善|--)$/u.test(card.description) ||
        truncatedLocations.test(card.headers.at(-1) ?? '')
      ) {
        const detail = await readDetail(job, context);
        if ((card.title && detail.title !== card.title) || detail.recruitmentCategory !== category)
          throw new SourceError('parse_changed', 'Moka card differs from the official detail.');
        const full = (detail.locations ?? [])
          .map((part) => part.replace(truncatedLocations, '').trim())
          .filter(Boolean);
        if (full.length) return { ...detail, locations: full };
        return {
          ...detail,
          locations: locations.length ? locations : labeledLocations(detail.description),
          provenance: {
            ...detail.provenance,
            locations: locations.length ? '官网标题栏工作地点' : '官网正文工作地点',
          },
        };
      }
      return {
        externalJobId: id,
        title: card.title,
        description: card.description,
        detailUrl: card.url,
        ...(employer ? { department: employer } : {}),
        locations: locations.length ? locations : labeledLocations(card.description),
        employmentType: card.headers.find((field) => employmentTypes.has(field)) ?? null,
        recruitmentCategory: category,
        provenance: {
          description: '官网职位展开正文',
          locations: locations.length ? '官网标题栏工作地点' : '官网正文工作地点',
          recruitmentCategory: '官网分区与职位性质',
        },
      };
    },
  };
}

/** 按企业清单注册已核实可读取完整展开正文的 Moka 公开门户。 */
export function createMokaCardCompanyRuntime(
  member: CompanySourceMember,
  employment?: MokaEmployment,
  employer?: string,
): CompanySourceRuntime {
  return {
    member,
    adapters: Object.fromEntries(
      member.catalog.flatMap(({ company, channel, sources }) =>
        sources.map((source) => [
          source.adapterKey,
          (registry: AdapterRegistry) => {
            registry.register(
              createMokaCardAdapter(
                { slug: company.slug, name: company.name },
                channel.type,
                source,
                employment,
                employer,
              ),
            );
          },
        ]),
      ),
    ),
  };
}
