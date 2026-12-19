import { z } from 'zod';
import {
  SourceError,
  type DiscoveredJob,
  type DiscoveryEvent,
  type SourceRequestContext,
} from '@jobhunter/recruitment/source-contracts';
import { collectMokaPage, createMokaAdapter, parseMokaDetail } from '../../shared/moka/runtime.js';
import type { RequiredJsonConfig } from '../../shared/required-json/adapter.js';
import { catlSocialEntry } from './catalog.js';

// 这些词均由独立详情的整段渲染结果核实；包含同一词的正常句子仍是职位正文。
const placeholder = z
  .string()
  .trim()
  .pipe(z.enum(['', '暂无', '待定', '待完善', '--']));
const cardSchema = z.object({
  id: z.uuid(),
  expandedCard: z.object({
    title: z.string().trim().min(1),
    location: z.string().trim().min(1),
    description: z
      .string()
      .trim()
      .min(1)
      .refine((body) => !placeholder.safeParse(body).success),
    url: z.url(),
  }),
});
const checkedDetails = z.object({
  id: z.uuid(),
  officialDetails: z.array(z.record(z.string(), z.unknown())),
});
const emptyCard = z.object({
  id: z.uuid(),
  expandedCard: z.object({
    title: z.string().trim().min(1),
    url: z.url(),
    description: placeholder.nullable(),
    hasEmbeddedBody: z.literal(false).optional(),
  }),
});

/** 社招展开卡片和独立详情使用相同正文，缺少地点等字段时按原路径获取完整详情。 */
export function createCatlSocialAdapter(): ReturnType<typeof createMokaAdapter> {
  const cards = { mode: 'verify-body' } as const;
  const base = createMokaAdapter(
    { slug: 'catl', name: '宁德时代' },
    'catl.social',
    'social',
    catlSocialEntry,
    undefined,
    true,
    cards,
  );
  const readDetail = base.fetchDetail;
  if (!readDetail) throw new SourceError('invalid_config', 'CATL detail reader missing.');
  /** 刊登为空的卡片再读独立详情，只有官网身份和空正文均被确认才计为缺少正文。 */
  async function verifyBlankBody(
    job: DiscoveredJob,
    context: SourceRequestContext<RequiredJsonConfig>,
  ): Promise<DiscoveredJob> {
    const blank = emptyCard.safeParse(job.raw);
    if (
      !blank.success ||
      blank.data.id !== job.externalJobId ||
      blank.data.expandedCard.url !== job.sourceUrl
    )
      return job;
    const page = await collectMokaPage(
      context,
      base.metadata.key,
      base.metadata.officialHosts,
      job.sourceUrl,
      cards.mode,
    );
    const [detail] = page.records;
    if (
      page.records.length !== 1 ||
      detail?.id !== job.externalJobId ||
      detail.title !== blank.data.expandedCard.title
    )
      return job;
    if (placeholder.safeParse(detail.description).success)
      return detail.hasEmbeddedBody === false
        ? { ...job, skip: { reason: 'missing_official_body', recruitmentCategory: 'social' } }
        : job;
    if (typeof detail.description !== 'string' || !detail.description.trim()) return job;
    // 详情实际有正文时直接传给归一化，省去重复访问并保留地点缺失的事实。
    return {
      ...job,
      raw: { id: job.externalJobId, category: 'social', officialDetails: page.records },
    };
  }
  return {
    ...base,
    async *discover(context): AsyncIterable<DiscoveryEvent> {
      for await (const event of base.discover(context)) {
        yield event.type === 'job'
          ? { ...event, job: await verifyBlankBody(event.job, context) }
          : event;
      }
    },
    fetchDetail(job, context) {
      const checked = checkedDetails.safeParse(job.raw);
      if (checked.success && checked.data.id === job.externalJobId)
        return Promise.resolve(
          parseMokaDetail(checked.data.officialDetails, job.sourceUrl, 'social', undefined, true),
        );
      const card = cardSchema.safeParse(job.raw);
      if (
        !card.success ||
        card.data.id !== job.externalJobId ||
        card.data.expandedCard.url !== job.sourceUrl
      )
        return readDetail(job, context).then((fields) => {
          if (placeholder.safeParse(fields.description).success)
            throw new SourceError(
              'parse_changed',
              'CATL job detail has no verified text description.',
            );
          return fields;
        });
      const { title, location, description, url } = card.data.expandedCard;
      return Promise.resolve({
        externalJobId: job.externalJobId,
        title,
        description,
        detailUrl: url,
        locations: location.split(/[、；;\s]+/u).filter(Boolean),
        recruitmentCategory: 'social',
        provenance: {
          description: '官网职位展开正文',
          locations: '官网工作地点',
          recruitmentCategory: '官网社会招聘入口',
        },
      });
    },
  };
}
