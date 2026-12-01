import { z } from 'zod';
import { convert } from 'html-to-text';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import type { SourceChannel } from '../../catalog/types.js';
import { createInlinePagedJsonAdapter } from '../paged-json/adapter.js';
import { parsePublic } from '../required-json/adapter.js';

const configSchema = z.object({}).strict();
const jobSchema = z.object({
  Id: z.uuid(),
  JobAdName: z.string().trim().min(1),
  CategoryId: z.enum(['1', '2', '3']),
  LocNames: z.array(z.string()),
  Duty: z.string().nullish(),
  Require: z.string().nullish(),
  Kind: z.string().nullish(),
  Degree: z.string().nullish(),
  ChangeDate: z.string().nullish(),
});

/** 北森公开列表已含完整职责与要求；分类来自官方 CategoryId，正文禁止回退为标题。 */
export function createBeisenManufacturingAdapter(
  company: { slug: string; name: string },
  host: string,
  channel: SourceChannel,
): JobSourceAdapter<Record<string, never>, never> {
  const categoryId = channel === 'intern' ? '3' : channel === 'campus' ? '2' : '1';
  // 实习由社会职位页面的官方招聘类别筛选，不能伪造不存在的 /intern 页面。
  const route = channel === 'campus' ? 'campus' : 'social';
  const entryUrl = `https://${host}/${route}/jobs`;
  return createInlinePagedJsonAdapter({
    metadata: {
      key: `${company.slug}.${channel}`,
      version: '1.0.0',
      company,
      recruitmentType: channel === 'social' ? 'social' : 'campus',
      canonicalEntryUrl: entryUrl,
      officialHosts: [host],
      capabilities: { detail: 'inline', pagination: 'page', transport: 'json' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema,
    pageSize: () => 20,
    request: ({ page, requestId, signal, timeoutMs }) => ({
      sourceKey: `${company.slug}.${channel}`,
      requestId,
      signal,
      timeoutMs,
      url: `https://${host}/api/Jobad/GetJobAdPageList`,
      allowedHosts: [host],
      method: 'POST',
      responseType: 'json',
      headers: { 'content-type': 'application/json', origin: `https://${host}`, referer: entryUrl },
      body: JSON.stringify({
        PageIndex: page - 1,
        PageSize: 20,
        Category: [categoryId],
        KeyWords: '',
        SpecialType: 0,
        PortalId: '',
        DisplayFields: ['Category', 'Kind', 'LocId', 'PostDate', 'Degree'],
      }),
    }),
    parsePage(body) {
      const data = parsePublic(
        z.object({
          Code: z.literal(200),
          Count: z.number().int().nonnegative(),
          Data: z.array(jobSchema),
        }),
        body,
      );
      if (data.Data.some((row) => row.CategoryId !== categoryId))
        throw new SourceError('parse_changed', 'Beisen recruitment category differs.');
      return { records: data.Data, total: data.Count };
    },
    parseRecord: (value) => parsePublic(jobSchema, value),
    fields(row) {
      if (row.CategoryId !== categoryId)
        throw new SourceError('parse_changed', 'Beisen job category differs.');
      const duty = convert(row.Duty ?? '', { wordwrap: false }).trim();
      const requirement = convert(row.Require ?? '', { wordwrap: false }).trim();
      if (!duty && !requirement)
        throw new SourceError('parse_changed', 'Beisen official job body is missing.');
      const published = row.ChangeDate ? Date.parse(row.ChangeDate) : NaN;
      return {
        externalJobId: row.Id,
        title: row.JobAdName,
        description: [duty && `岗位职责\n${duty}`, requirement && `任职要求\n${requirement}`]
          .filter(Boolean)
          .join('\n\n'),
        recruitmentCategory: channel === 'intern' ? 'internship' : channel,
        locations: row.LocNames,
        employmentType: row.Kind ?? null,
        educationText: row.Degree ?? null,
        detailUrl: `https://${host}/${route}/detail?jobAdId=${row.Id}`,
        publishedAtMs: Number.isFinite(published) ? published : null,
        provenance: {
          description: '$.Duty + $.Require',
          recruitmentCategory: '$.CategoryId',
          locations: '$.LocNames',
        },
      };
    },
  });
}
