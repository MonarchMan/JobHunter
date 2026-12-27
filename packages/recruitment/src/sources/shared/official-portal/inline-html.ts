import { createHash } from 'node:crypto';
import { z } from 'zod';
import { createInlinePagedJsonAdapter, type ParsedInlinePage } from '../paged-json/adapter.js';
import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';

/** 在官网列表内直接展开正文、没有独立详情编号的职位。 */
export const inlineHtmlRow = z.object({
  title: z.string().trim().min(1),
  place: z.string().trim().min(1),
  description: z.string().trim().min(1),
  page: z.number().int().positive(),
});

/** 只允许在已核实的同站页面内翻页，页码和职位正文变化不改变标题与地点构成的身份。 */
export function createInlineHtmlAdapter(options: {
  readonly company: { slug: string; name: string };
  readonly recruitmentType: 'mixed' | 'social';
  readonly pageSize: number;
  readonly allowEmptyList?: boolean;
  /** 部分多语言站用语言首选项选择中文版，不能接受客户端默认的通配符。 */
  readonly language?: string;
  readonly pageUrl: (page: number) => string;
  readonly parsePage: (
    body: unknown,
    page: number,
  ) => ParsedInlinePage<z.infer<typeof inlineHtmlRow>>;
}): JobSourceAdapter<Record<string, never>, never> {
  const { company, pageUrl, parsePage } = options;
  const sourceKey = company.slug + '.social';
  const entry = pageUrl(1);
  const hosts = [new URL(entry).hostname];
  return createInlinePagedJsonAdapter({
    metadata: {
      key: sourceKey,
      version: '0.1.0',
      company,
      recruitmentType: options.recruitmentType,
      canonicalEntryUrl: entry,
      officialHosts: hosts,
      capabilities: { detail: 'inline', pagination: 'page', transport: 'html' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: 'title-location',
    },
    configSchema: z.object({}).strict(),
    allowEmptyList: options.allowEmptyList ?? false,
    pageSize: () => options.pageSize,
    request: ({ page, requestId, signal, timeoutMs }) => ({
      url: pageUrl(page),
      sourceKey,
      requestId,
      signal,
      timeoutMs,
      allowedHosts: hosts,
      responseType: 'text',
      ...(options.language ? { headers: { 'accept-language': options.language } } : {}),
    }),
    parsePage,
    parseRecord: (r) => inlineHtmlRow.parse(r),
    fields: (r) => ({
      externalJobId: createHash('sha256')
        .update(JSON.stringify([r.title, r.place]))
        .digest('hex'),
      title: r.title,
      description: r.description,
      locations: r.place.split(/[、，]/u),
      detailUrl: pageUrl(r.page),
    }),
  });
}
