import { z } from 'zod';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceMember } from '../../catalog/industry-package.js';
import {
  createInlinePagedJsonAdapter,
  type InlineJobFields,
  type ParsedInlinePage,
} from '../paged-json/adapter.js';

/** 前程无忧企业校招专题直接内嵌岗位正文；每个企业分别解析其公开页面使用的数据文件。 */
export function create51JobCampaign<T>(
  member: CompanySourceMember,
  dataFile: string,
  schema: z.ZodType<T>,
  parsePage: (value: unknown) => ParsedInlinePage<T>,
  fields: (row: T, entry: string) => InlineJobFields,
): JobSourceAdapter<Record<string, never>, never> {
  const campus = member.catalog.find(({ channel }) => channel.type === 'campus');
  const source = campus?.sources[0];
  if (!campus || !source)
    throw new SourceError('invalid_config', 'Campus campaign source missing.');
  return createInlinePagedJsonAdapter({
    metadata: {
      key: source.adapterKey,
      version: '1.0.0',
      company: { slug: campus.company.slug, name: campus.company.name },
      recruitmentType: 'campus',
      canonicalEntryUrl: source.baseUrl,
      officialHosts: ['campus.51job.com', 'xyz.51job.com'],
      capabilities: { detail: 'inline', pagination: 'none', transport: 'embedded_json' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: z.object({}).strict(),
    pageSize: () => Number.MAX_SAFE_INTEGER,
    request: (ctx) => ({
      sourceKey: source.adapterKey,
      requestId: ctx.requestId,
      signal: ctx.signal,
      timeoutMs: ctx.timeoutMs,
      url: new URL(dataFile, source.baseUrl).href,
      allowedHosts: ['campus.51job.com'],
      responseType: 'text',
    }),
    parsePage,
    parseRecord: (row) => schema.parse(row),
    fields: (row) => fields(row, source.baseUrl),
  });
}

/** 投递链接的企业账户与职位编号同时有效，才可采用该编号作为专题内的岗位身份。 */
export function campaignJobId(link: URL, tenant: string): string {
  const id = link.searchParams.get('jobid');
  if (
    link.origin !== 'https://xyz.51job.com' ||
    link.pathname !== '/external/apply.aspx' ||
    link.searchParams.get('ctmid') !== tenant ||
    !id ||
    !/^\d+$/u.test(id)
  )
    throw new SourceError('parse_changed', 'Campus campaign employer or job identity changed.');
  return id;
}
