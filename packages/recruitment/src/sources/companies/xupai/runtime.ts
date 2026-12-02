import { z } from 'zod';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { select, descendants, attribute, text } from '../../shared/official-portal/html.js';
import {
  createInlinePagedJsonAdapter,
  type ParsedInlinePage,
} from '../../shared/paged-json/adapter.js';
import { companySourceMember } from './catalog.js';

const host = 'www.xupai.com';
const pageUrl = (page: number): string =>
  page === 1
    ? 'https://www.xupai.com/job/'
    : `https://www.xupai.com/job/index.php?lang=cn&class2=36&page=${String(page)}`;
const rowSchema = z.object({
  id: z.string().regex(/^\d+$/),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  page: z.number().int().positive(),
});

/** 仅凭真实职位容器与当前页校验空页；返回登录、验证页或模板改变都报错。 */
export function parseXupaiPage(
  body: unknown,
  page: number,
): ParsedInlinePage<z.infer<typeof rowSchema>> {
  if (typeof body !== 'string') throw new SourceError('parse_changed', '旭派未返回 HTML。');
  const [list] = select(body, 'ul.job-list');
  const [pager] = select(body, 'input#metPageT');
  const [active] = select(body, 'a.Ahover');
  const nextPage = select(body, 'div.met_pager')
    .flatMap((p) => descendants(p, 'a'))
    .some((a) => text(a).trim() === '下一页');
  if (!list || !pager || !active || Number(text(active).trim()) !== page)
    throw new SourceError('parse_changed', '旭派招聘列表或页码已改变。');
  const records = list.children
    .filter((node) => node.type === 'tag')
    .map((node) => {
      const nodes = [node, ...descendants(node, 'a'), ...descendants(node, 'button')];
      const id = nodes.map((n) => attribute(n, 'data-jobid')).find(Boolean);
      const title = ['h2', 'h3', 'h4', 'h5']
        .flatMap((tag) => descendants(node, tag))
        .map(text)
        .at(0);
      const content = descendants(node, 'div').find((n) =>
        (attribute(n, 'class') ?? '').split(/\s+/u).includes('met-editor'),
      );
      return rowSchema.parse({ id, title, description: content && text(content), page });
    });
  return { records, total: null, hasNext: nextPage };
}

/** 岗位 ID 取自官网模板已展示的职位编号；官网未注明的字段保留未知。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'xupai.social': (registry) => {
      registry.register(
        createInlinePagedJsonAdapter({
          metadata: {
            key: 'xupai.social',
            version: '0.1.0',
            company: { slug: 'xupai', name: '旭派电池' },
            recruitmentType: 'mixed',
            canonicalEntryUrl: pageUrl(1),
            officialHosts: [host],
            capabilities: { detail: 'inline', pagination: 'page', transport: 'html' },
            defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
            externalIdFingerprintVersion: null,
          },
          configSchema: z.object({}).strict(),
          allowEmptyList: true,
          pageSize: () => 100,
          request: ({ page, requestId, signal, timeoutMs }) => ({
            url: pageUrl(page),
            sourceKey: 'xupai.social',
            requestId,
            signal,
            timeoutMs,
            allowedHosts: [host],
            responseType: 'text',
          }),
          parsePage: parseXupaiPage,
          parseRecord: (r) => rowSchema.parse(r),
          fields: (r) => ({
            externalJobId: r.id,
            title: r.title,
            description: r.description,
            detailUrl: pageUrl(r.page),
          }),
        }),
      );
    },
  },
};
