import { z } from 'zod';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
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

/** 用户已核验官网 position 入口为社招；按入口归类并保留原始编码，不猜测 type 字典。 */
export function createUnitreeAdapter(): JobSourceAdapter<Record<string, never>, never> {
  return createInlinePagedJsonAdapter({
    metadata: {
      key: 'unitree.social',
      version: '1.1.0',
      company: { slug: 'unitree', name: '宇树科技' },
      recruitmentType: 'social',
      canonicalEntryUrl: 'https://www.unitree.com/cn/position/',
      officialHosts: ['www.unitree.com', 'api.unitree.com'],
      capabilities: { detail: 'inline', pagination: 'page', transport: 'json' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: z.object({}).strict(),
    pageSize: () => officialSyncPageSize,
    request: ({ page, requestId, signal, timeoutMs }) => ({
      sourceKey: 'unitree.social',
      requestId,
      signal,
      timeoutMs,
      method: 'GET',
      responseType: 'json',
      url: `https://api.unitree.com/website/job/list?perPage=${String(officialSyncPageSize)}&page=${String(page)}`,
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
        recruitmentCategory: 'social',
        description: [duty && `岗位职责\n${duty}`, ability && `任职要求\n${ability}`]
          .filter(Boolean)
          .join('\n\n'),
        detailUrl: `https://www.unitree.com/cn/position/${row.id}/`,
        sourcePrivateJson: { officialRecruitmentType: row.type, cityId: row.cityId },
        provenance: {
          description: '$.duty + $.ability',
          recruitmentCategory: 'position portal scope confirmed as social by user on 2026-12-01',
          locations: '$.cityId + official formatBaseInfo',
        },
      };
    },
  });
}
