import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { attribute, descendants, select, text } from '../../shared/official-portal/html.js';
import { createRequiredHtmlAdapter } from '../../shared/official-portal/required-html.js';
import { companySourceMember } from './catalog.js';
import { createZttCampusAdapter } from './campus.js';

/** 目录页与详情页的数字岗位链接保持同一身份。 */
const detailUrl = (id: string): string => {
  if (!/^\d+$/.test(id)) throw new SourceError('parse_changed', 'ZTT job identity changed.');
  return `https://www.ztt.cn/job/show-${id}.html`;
};
/** 聚合主表无类别列，集团页脚的校社选择与主题相反，不能填作职位类型。 */
function createZttMainAdapter(): ReturnType<typeof createRequiredHtmlAdapter> {
  return createRequiredHtmlAdapter(companySourceMember, 'social', {
    detailUrl,
    listIds(html) {
      const [table] = select(html, '.list-auto').flatMap((root) => descendants(root, 'table'));
      const [pager] = select(html, '.digg');
      if (
        !table ||
        descendants(table, 'th')
          .map((node) => text(node).trim())
          .join('|') !== '招聘职位|招聘单位|工作地点|发布日期|职位申请' ||
        !pager ||
        descendants(pager, 'a').length
      )
        throw new SourceError('parse_changed', 'ZTT recruitment table or paging changed.');
      return descendants(table, 'tr').flatMap((row) => {
        const cells = descendants(row, 'td');
        const first = cells[0];
        if (!first || (cells.length === 1 && text(first).trim() === '暂无招聘记录')) return [];
        const link = descendants(first, 'a')[0];
        const id = link && /^\/job\/show-(\d+)\.html$/.exec(attribute(link, 'href') ?? '')?.[1];
        if (!id || cells.length !== 5)
          throw new SourceError('parse_changed', 'ZTT posting row changed.');
        return [id];
      });
    },
    parseDetail(html, id) {
      const fields = Object.fromEntries(
        select(html, '.dl-list')
          .flatMap((root) => descendants(root, 'dl'))
          .map((node) => [
            descendants(node, 'dt')
              .map(text)
              .join('')
              .trim()
              .replace(/[:：]$/u, ''),
            descendants(node, 'dd').map(text).join('').trim(),
          ]),
      );
      const [root] = select(html, '.entry.infos');
      const wrapper =
        root &&
        descendants(root, 'div').find((node) =>
          node.children.some((child) => child.name === 'h2' && text(child).trim() === '岗位描述'),
        );
      const description = wrapper?.children
        .filter((child) => child.name === 'div')
        .map(text)
        .join('\n')
        .trim();
      if (
        !root ||
        !description ||
        !fields['职位名称'] ||
        !descendants(root, 'a').some((a) => attribute(a, 'href') === `/job/job_apply-${id}.html`)
      )
        throw new SourceError('parse_changed', 'ZTT official detail changed.');
      return {
        externalJobId: id,
        title: fields['职位名称'],
        description,
        detailUrl: detailUrl(id),
        locations: fields['工作地点'] ? [fields['工作地点']] : [],
        recruitmentCategory: null,
      };
    },
  });
}
/** 官网列表和校招专题各自独立运行。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'ztt.social': (registry) => {
      registry.register(createZttMainAdapter());
    },
    'ztt.campus': (registry) => {
      registry.register(createZttCampusAdapter());
    },
  },
};
