import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { attribute, descendants, select, text } from '../../shared/official-portal/html.js';
import { createRequiredHtmlAdapter } from '../../shared/official-portal/required-html.js';
import { companySourceMember } from './catalog.js';

/** 官网详情的分类号和职位号共同组成稳定路由；只接受官网明示的格式。 */
function detailUrl(id: string): string {
  if (!/^\d+-\d+$/.test(id)) throw new SourceError('parse_changed', 'Shoto job identity changed.');
  return `https://www.shuangdeng.com.cn/view-${id}.html`;
}
/** 逐个地区表确认页头和岗位列，网页内隐藏的非当前地区亦属同一完整页面。 */
export function shotoIds(html: string): string[] {
  const tables = select(html, '.job-info').flatMap((root) => descendants(root, 'table'));
  if (
    !tables.length ||
    tables.some(
      (table) =>
        descendants(table, 'th').map(text).join('|') !==
        '职位名称|职位类别|招聘人数|工作地点|发布日期',
    )
  )
    throw new SourceError('parse_changed', 'Shoto jobs table changed.');
  return tables.flatMap((table) =>
    descendants(table, 'tr').flatMap((row) => {
      const cells = descendants(row, 'td');
      const first = cells[0];
      if (!first) return [];
      const link = descendants(first, 'a')[0];
      const id = link && /^\/view-(\d+-\d+)\.html$/.exec(attribute(link, 'href') ?? '')?.[1];
      if (!id || cells.length !== 5)
        throw new SourceError('parse_changed', 'Shoto job link changed.');
      return [id];
    }),
  );
}
/** 只取职位标题、标注字段及正文，页头联系方式不属于标题或工作描述。 */
const adapter = (): ReturnType<typeof createRequiredHtmlAdapter> =>
  createRequiredHtmlAdapter(companySourceMember, 'social', {
    detailUrl,
    listIds: shotoIds,
    parseDetail(html, id) {
      const title = select(html, '.N-jobtitle')
        .flatMap((root) => descendants(root, 'span'))
        .map(text)
        .join('')
        .trim();
      const sections = select(html, '.N-jobshow').map((node) => text(node).trim());
      const info = Object.fromEntries(
        select(html, '.jdetail-list')
          .flatMap((root) => descendants(root, 'span'))
          .map((node) => [
            descendants(node, 'em').map(text).join('').replace(/：$/, ''),
            descendants(node, 'label').map(text).join('').trim(),
          ]),
      );
      if (!title || sections.length !== 2 || !sections[0])
        throw new SourceError('parse_changed', 'Shoto job detail changed.');
      return {
        externalJobId: id,
        title,
        description: sections.filter(Boolean).join('\n\n'),
        detailUrl: detailUrl(id),
        locations: (info['工作地点'] ?? '').split('、').filter(Boolean),
        educationText: info['学历要求'] ?? null,
        experienceText: info['工作年限'] ?? null,
        recruitmentCategory: null,
      };
    },
  });
/** 注册双登地区热招源；校招门户活动文章另记于调研清单。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'shoto.social': (registry) => {
      registry.register(adapter());
    },
  },
};
