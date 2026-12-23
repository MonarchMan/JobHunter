import { z } from 'zod';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import { convert } from 'html-to-text';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import type { SourceChannel } from '../../catalog/types.js';
import { createInlinePagedJsonAdapter } from '../../shared/paged-json/adapter.js';
import { parsePublic } from '../../shared/required-json/adapter.js';

const host = 'recruit.inovance.com';
const jobSchema = z.object({
  adId: z.uuid(),
  adJobName: z.string().trim().min(1),
  recruitType: z.enum(['1', '2', '5']),
  workLocation: z.array(z.object({ name: z.string().min(1) })),
  jobDescription: z.string().nullable(),
  jobRequirement: z.string().nullable(),
  segment: z.string().nullish(),
  degreeDesc: z.string().nullish(),
  yearsOfWorkingDesc: z.string().nullish(),
});

/** 汇川使用广告 ID 与门户公开类型字典；列表含完整正文，不额外重复请求详情。 */
export function createInovanceAdapter(
  channel: SourceChannel,
): JobSourceAdapter<Record<string, never>, never> {
  const type = channel === 'intern' ? '5' : channel === 'campus' ? '1' : '2';
  return createInlinePagedJsonAdapter({
    metadata: {
      key: `inovance.${channel}`,
      version: '1.0.0',
      company: { slug: 'inovance', name: '汇川技术' },
      recruitmentType: channel === 'social' ? 'social' : 'campus',
      canonicalEntryUrl: `https://${host}/${channel}/jobs`,
      officialHosts: [host],
      capabilities: { detail: 'inline', pagination: 'page', transport: 'json' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: z.object({}).strict(),
    pageSize: () => officialSyncPageSize,
    request: ({ page, requestId, signal, timeoutMs }) => ({
      sourceKey: `inovance.${channel}`,
      requestId,
      signal,
      timeoutMs,
      url: `https://${host}/prod-portal-api/position/ad/search`,
      allowedHosts: [host],
      method: 'POST',
      responseType: 'json',
      // 门户标识为官网静态公共配置，不是用户凭据。
      headers: {
        'content-type': 'application/json',
        'X-Portal-Id': '019daf7d-4d1a-7634-87af-1f089498b6f2',
      },
      body: JSON.stringify({
        pageNum: page,
        pageSize: officialSyncPageSize,
        recruitTypes: [Number(type)],
        sortBy: 'recommended',
        hotOnly: false,
        topOnly: false,
        longTermOnly: false,
      }),
    }),
    parsePage(body) {
      const data = parsePublic(
        z.object({
          code: z.literal(200),
          data: z.object({ total: z.number().int().nonnegative(), records: z.array(jobSchema) }),
        }),
        body,
      ).data;
      if (data.records.some((row) => row.recruitType !== type))
        throw new SourceError('parse_changed', 'Inovance recruitment category differs.');
      return { records: data.records, total: data.total };
    },
    parseRecord: (value) => parsePublic(jobSchema, value),
    fields(row) {
      if (row.recruitType !== type)
        throw new SourceError('parse_changed', 'Inovance job category differs.');
      const duty = convert(row.jobDescription ?? '', { wordwrap: false }).trim();
      const requirement = convert(row.jobRequirement ?? '', { wordwrap: false }).trim();
      if (!duty && !requirement)
        throw new SourceError('parse_changed', 'Inovance official job body is missing.');
      return {
        externalJobId: row.adId,
        title: row.adJobName,
        description: [duty && `岗位职责\n${duty}`, requirement && `任职要求\n${requirement}`]
          .filter(Boolean)
          .join('\n\n'),
        recruitmentCategory: channel === 'intern' ? 'internship' : channel,
        detailUrl: `https://${host}/jobs/${row.adId}`,
        locations: row.workLocation.map((location) => location.name),
        department: row.segment ?? null,
        educationText: row.degreeDesc ?? null,
        experienceText: row.yearsOfWorkingDesc ?? null,
        provenance: {
          description: '$.jobDescription + $.jobRequirement',
          recruitmentCategory: '$.recruitType',
          locations: '$.workLocation[].name',
        },
      };
    },
  });
}
