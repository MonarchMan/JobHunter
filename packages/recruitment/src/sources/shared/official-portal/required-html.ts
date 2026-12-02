import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { SourceRequestContext } from '@jobhunter/recruitment/source-contracts';
import { createRequiredJsonAdapter, type RequiredJsonConfig } from '../required-json/adapter.js';
import type { InlineJobFields } from '../paged-json/adapter.js';
import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { SourceChannel } from '../../catalog/types.js';

/** CMS 招聘页公布整张职位表；每条正文仍须从同站独立详情获取。 */
export function createRequiredHtmlAdapter(
  member: CompanySourceMember,
  channel: SourceChannel,
  protocol: {
    listIds(html: string): string[];
    detailUrl(id: string): string;
    parseDetail(html: string, id: string): InlineJobFields;
  },
): ReturnType<typeof createRequiredJsonAdapter> {
  const entry = member.catalog.find((row) => row.channel.type === channel);
  const source = entry?.sources[0];
  if (!entry || !source) throw new SourceError('invalid_config', 'Missing official HTML source.');
  const host = new URL(source.baseUrl).hostname;
  const sourceKey = source.adapterKey;
  async function read(
    context: SourceRequestContext<RequiredJsonConfig>,
    url: string,
  ): Promise<string> {
    const result = await context.http.request<string>({
      url,
      allowedHosts: [host],
      sourceKey,
      requestId: context.requestId,
      signal: context.signal,
      timeoutMs: context.timeoutMs,
      responseType: 'text',
    });
    if (typeof result.body !== 'string' || result.url !== url)
      throw new SourceError('parse_changed', 'Official HTML address or response changed.');
    return result.body;
  }
  const adapter = createRequiredJsonAdapter({
    company: { slug: entry.company.slug, name: entry.company.name },
    channel,
    entryUrl: source.baseUrl,
    hosts: [host],
    pageSize: 1,
    detailCategory: true,
    detailUrl: (id) => protocol.detailUrl(id),
    async readPage(context) {
      const ids = protocol.listIds(await read(context, source.baseUrl));
      return {
        records: ids.map((id) => ({ id, category: channel === 'intern' ? 'internship' : channel })),
        total: null,
        pageSize: Math.max(1, ids.length),
        hasNext: false,
      };
    },
    async readDetail(context, id) {
      return protocol.parseDetail(await read(context, protocol.detailUrl(id)), id);
    },
  });
  return {
    ...adapter,
    metadata: {
      ...adapter.metadata,
      recruitmentType: source.recruitmentType,
      capabilities: {
        detail: 'required' as const,
        pagination: 'none' as const,
        transport: 'html' as const,
      },
    },
  };
}
