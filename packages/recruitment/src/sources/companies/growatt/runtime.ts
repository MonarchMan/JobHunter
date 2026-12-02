import { createHash } from 'node:crypto';
import { z } from 'zod';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { select, descendants, text, attribute } from '../../shared/official-portal/html.js';
import {
  createInlinePagedJsonAdapter,
  type ParsedInlinePage,
} from '../../shared/paged-json/adapter.js';
import { companySourceMember } from './catalog.js';

const host = 'www.growatt.com';
const pageUrl = (page: number): string => `https://${host}/about/join-us?page=${String(page)}`;
const rowSchema = z.object({
  title: z.string().trim().min(1),
  place: z.string().trim().min(1),
  description: z.string().trim().min(1),
  page: z.number().int().positive(),
});

/** 以官网当前页和下一页按钮决定分页边界，拒绝缺卡片正文或错页。 */
export function parseGrowattPage(
  body: unknown,
  page: number,
): ParsedInlinePage<z.infer<typeof rowSchema>> {
  if (typeof body !== 'string')
    throw new SourceError('parse_changed', '古瑞瓦特官网未返回职位页面。');
  const [pager] = select(body, 'div.ym');
  const buttons = pager ? descendants(pager, 'p') : [];
  const current = buttons.find((p) => attribute(p, 'class') === 'on');
  if (!current || Number(text(current).trim()) !== page || select(body, 'div.jryc').length !== 1)
    throw new SourceError('parse_changed', '古瑞瓦特官网列表或页码已改变。');
  const next = buttons
    .filter((p) => attribute(p, 'class') === 'b')
    .flatMap((p) => descendants(p, 'a'));
  if (next[0] && attribute(next[0], 'href') !== pageUrl(page + 1))
    throw new SourceError('parse_changed', '古瑞瓦特官网下一页地址不连续。');
  const records = select(body, 'div.jryca').map((card) => {
    const sections = card.children.filter((child) => child.type === 'tag');
    const head = sections.find((n) => attribute(n, 'class') === 'jryca_a');
    const detail = sections.find((n) => attribute(n, 'class') === 'jryca_b');
    const content = detail?.children.find((n) => n.name === 'div');
    const labels = head ? descendants(head, 'p').map((n) => text(n).trim()) : [];
    return rowSchema.parse({
      title: labels[0],
      place: labels[1],
      description: content && text(content).trim(),
      page,
    });
  });
  return { records, total: null, hasNext: next.length > 0 };
}

/** 官网未给职位编号；标题和工作地点构成站内自然键，正文与页码变化不改变职位身份。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'growatt.social': (registry) => {
      registry.register(
        createInlinePagedJsonAdapter({
          metadata: {
            key: 'growatt.social',
            version: '0.1.0',
            company: { slug: 'growatt', name: '古瑞瓦特' },
            recruitmentType: 'mixed',
            canonicalEntryUrl: pageUrl(1),
            officialHosts: [host],
            capabilities: { detail: 'inline', pagination: 'page', transport: 'html' },
            defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
            externalIdFingerprintVersion: 'title-location',
          },
          configSchema: z.object({}).strict(),
          allowEmptyList: true,
          pageSize: () => 4,
          request: ({ page, requestId, signal, timeoutMs }) => ({
            url: pageUrl(page),
            sourceKey: 'growatt.social',
            requestId,
            signal,
            timeoutMs,
            allowedHosts: [host],
            responseType: 'text',
          }),
          parsePage: parseGrowattPage,
          parseRecord: (r) => rowSchema.parse(r),
          fields: (r) => ({
            externalJobId: createHash('sha256')
              .update(JSON.stringify([r.title, r.place]))
              .digest('hex'),
            title: r.title,
            description: r.description,
            locations: r.place.split(/[、，]/u),
            detailUrl: pageUrl(r.page),
          }),
        }),
      );
    },
  },
};
