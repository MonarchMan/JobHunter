import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import type { z } from 'zod';
import type { ParsedInlinePage } from '../../shared/paged-json/adapter.js';
import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { attribute, descendants, select, text } from '../../shared/official-portal/html.js';
import {
  createInlineHtmlAdapter,
  inlineHtmlRow,
} from '../../shared/official-portal/inline-html.js';
import { campusMember, companySourceMember, socialPage } from './catalog.js';

/** 概伦校园页和社招页共用模板，只有栏目、当前页、下一页均匹配才允许确认覆盖。 */
function parseSocialPage(
  body: unknown,
  page: number,
): ParsedInlinePage<z.infer<typeof inlineHtmlRow>> {
  if (typeof body !== 'string')
    throw new SourceError('parse_changed', '概伦电子社招没有返回官网页面。');
  // 1、核实公开栏目和页码，末页有明确的禁用箭头，不能用缺少分页组件代替。
  const [heading] = select(body, 'div.page_tit');
  const [pager] = select(body, 'div.pager');
  const buttons = pager ? descendants(pager, 'a') : [];
  const current = buttons.find((node) => attribute(node, 'class') === 'active');
  const next = buttons.find((node) => attribute(node, 'class')?.includes('fa-angle-right'));
  const lists = select(body, 'ul.job_list_ul');
  const [list] = lists;
  if (
    !heading ||
    text(heading).trim() !== '社会招聘' ||
    !current ||
    Number(text(current)) !== page ||
    !next ||
    !list ||
    lists.length !== 1
  )
    throw new SourceError('parse_changed', '概伦电子社招栏目、页码或列表已改变。');
  const hasNext = !attribute(next, 'class')?.includes('disabled');
  const target = new URL(socialPage(page + 1));
  const href = attribute(next, 'href');
  if (href !== (hasNext ? target.pathname + target.search + '#list' : 'javascript:;'))
    throw new SourceError('parse_changed', '概伦电子社招下一页地址不连续。');

  // 2、仅将列表直属条目视为职位，忽略描述中的富文本列表。保留完整工作地点与正文。
  const records = list.children
    .filter((item) => item.type === 'tag' && item.name === 'li')
    .map((item) => {
      const header = item.children.find((node) => attribute(node, 'class') === 'title_con');
      const body = item.children.find((node) => attribute(node, 'class') === 'con');
      const title = header && descendants(header, 'h3')[0];
      const place = header && descendants(header, 'span')[0];
      if (!title || !place || !body || !descendants(body, 'p').some((p) => text(p).trim()))
        throw new SourceError('parse_changed', '概伦电子社招缺少职位或正文。');
      return inlineHtmlRow.parse({
        title: text(title),
        place: text(place),
        description: body.children
          .map((node) => text(node).trim())
          .filter(Boolean)
          .join('\n'),
        page,
      });
    });
  if (!records.length)
    throw new SourceError('parse_changed', '概伦电子社招列表没有有效的职位条目。');
  return { records, total: null, hasNext };
}

/** 校招按北森招聘编号识别，社招在企业官网按标题和地点识别。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    ...createBeisenCompanyRuntime(campusMember).adapters,
    'primarius.social': (registry) => {
      registry.register(
        createInlineHtmlAdapter({
          company: { slug: 'primarius', name: '概伦电子' },
          recruitmentType: 'social',
          language: 'zh-CN,zh;q=0.9',
          pageSize: 5,
          pageUrl: socialPage,
          parsePage: parseSocialPage,
        }),
      );
    },
  },
};
