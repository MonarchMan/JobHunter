import { z } from 'zod';
import { convert } from 'html-to-text';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import { createInlinePagedJsonAdapter } from '../../shared/paged-json/adapter.js';
import { parsePublic } from '../../shared/required-json/adapter.js';

const jobSchema = z.object({
  id: z.string().regex(/^\d+$/),
  title: z.string().trim().min(1),
  duty: z.string(),
  ability: z.string(),
  cityId: z.string(),
  categoryId: z.string(),
  groupId: z.string(),
  type: z.string(),
});

/** 宇树通用招聘列表没有公开类型字典，保留 null 分类及原始编码，不伪造实习或校招归属。 */
export function createUnitreeAdapter(): JobSourceAdapter<Record<string, never>, never> {
  return createInlinePagedJsonAdapter({
    metadata: {
      key: 'unitree.social',
      version: '1.0.0',
      company: { slug: 'unitree', name: '宇树科技' },
      recruitmentType: 'mixed',
      canonicalEntryUrl: 'https://www.unitree.com/cn/position/',
      officialHosts: ['www.unitree.com', 'api.unitree.com'],
      capabilities: { detail: 'inline', pagination: 'page', transport: 'json' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: z.object({}).strict(),
    pageSize: () => 50,
    request: ({ page, requestId, signal, timeoutMs }) => ({
      sourceKey: 'unitree.social',
      requestId,
      signal,
      timeoutMs,
      method: 'GET',
      responseType: 'json',
      url: `https://api.unitree.com/website/job/list?perPage=50&page=${String(page)}`,
      allowedHosts: ['api.unitree.com'],
    }),
    parsePage(body) {
      const data = parsePublic(
        z.object({
          code: z.literal(100),
          data: z.object({ count: z.number().int().nonnegative(), items: z.array(jobSchema) }),
        }),
        body,
      ).data;
      return { records: data.items, total: data.count };
    },
    parseRecord: (value) => parsePublic(jobSchema, value),
    fields(row) {
      const duty = convert(row.duty, { wordwrap: false }).trim();
      const ability = convert(row.ability, { wordwrap: false }).trim();
      if (!duty && !ability)
        throw new SourceError('parse_changed', 'Unitree official body is missing.');
      // 官网 formatBaseInfo 仅公开了 0571 对应杭州市，不将未知城市编码猜作国内地点。
      const locations = row.cityId === '0571' ? ['杭州市'] : [];
      return {
        externalJobId: row.id,
        title: row.title,
        locations,
        recruitmentCategory: null,
        description: [duty && `岗位职责\n${duty}`, ability && `任职要求\n${ability}`]
          .filter(Boolean)
          .join('\n\n'),
        detailUrl: `https://www.unitree.com/cn/position/${row.id}/`,
        sourcePrivateJson: { officialRecruitmentType: row.type, cityId: row.cityId },
        provenance: {
          description: '$.duty + $.ability',
          recruitmentCategory: 'official type labels unavailable',
          locations: '$.cityId + official formatBaseInfo',
        },
      };
    },
  });
}
