import { z } from 'zod';
import { officialSyncPageSize as pageSize } from '../../catalog/official-page-size.js';
import { convert } from 'html-to-text';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createInlinePagedJsonAdapter } from '../../shared/paged-json/adapter.js';
import { companySourceMember } from './catalog.js';

const host = 'www.chilwee.com';

/** 列表及行内详情共用一次请求，按官网分区字段校验每条记录。 */
function createAdapter(
  channel: 'campus' | 'social',
): JobSourceAdapter<Record<string, never>, never> {
  const key = 'chilwee.' + channel;
  const nature = channel === 'social' ? '1' : '2';
  const entryUrl = companySourceMember.catalog.find((item) => item.channel.type === channel)
    ?.sources[0]?.baseUrl;
  if (!entryUrl) throw new Error(`超威招聘目录缺少 ${channel} 入口。`);
  const rowSchema = z.object({
    id: z.number().int().positive(),
    positionName: z.string().trim().min(1),
    recruitNature: z.literal(nature),
    workLocationForCN: z.string().nullish(),
    jobResponsibilityZh: z.string().nullish(),
    jobRequirementZh: z.string().nullish(),
    recruitTypeForCN: z.string().nullish(),
    recruitType: z.string().min(1).nullish().catch(null),
  });
  return createInlinePagedJsonAdapter({
    metadata: {
      key,
      version: '0.1.0',
      company: { slug: 'chilwee', name: '超威' },
      recruitmentType: channel,
      canonicalEntryUrl: entryUrl,
      officialHosts: [host],
      capabilities: { detail: 'inline', pagination: 'page', transport: 'json' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: z.object({}).strict(),
    allowEmptyList: true,
    pageSize: () => pageSize,
    singleCategoryOnly: true,
    categoryId: (raw) => rowSchema.safeParse(raw).data?.recruitType ?? null,
    request: ({ page, requestId, signal, timeoutMs, categoryIds }) => ({
      sourceKey: key,
      requestId,
      signal,
      timeoutMs,
      allowedHosts: [host],
      responseType: 'json',
      url: `https://${host}/admin/system/socialRecruit/list?pageNum=${String(page)}&pageSize=${String(pageSize)}&recruitNature=${nature}${
        categoryIds?.length === 1 ? '&recruitType=' + encodeURIComponent(categoryIds.join('')) : ''
      }`,
    }),
    parsePage(body) {
      const page = z
        .object({
          code: z.literal(200),
          total: z.number().int().nonnegative(),
          rows: z.array(rowSchema),
        })
        .parse(body);
      return { records: page.rows, total: page.total };
    },
    parseRecord: (row) => rowSchema.parse(row),
    fields(row) {
      const description = convert(
        [row.jobResponsibilityZh, row.jobRequirementZh].filter(Boolean).join('<br>'),
        { wordwrap: false },
      ).trim();
      if (!description) throw new SourceError('parse_changed', '超威官网职位缺少职责和任职要求。');
      return {
        externalJobId: String(row.id),
        title: row.positionName,
        detailUrl: entryUrl,
        description,
        locations: row.workLocationForCN ? [row.workLocationForCN] : [],
        taxonomyText: row.recruitTypeForCN ?? null,
        recruitmentCategory: channel,
        provenance: { recruitmentCategory: '$.recruitNature' },
      };
    },
  });
}

/** 将校招、社招注册到各自的限流与同步范围。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'chilwee.campus': (registry) => {
      registry.register(createAdapter('campus'));
    },
    'chilwee.social': (registry) => {
      registry.register(createAdapter('social'));
    },
  },
};
