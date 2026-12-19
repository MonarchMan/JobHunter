import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createDayeeAdapter } from '../../shared/dayee/adapter.js';
import { attribute, descendants, select, text } from '../../shared/official-portal/html.js';
import { createRequiredHtmlAdapter } from '../../shared/official-portal/required-html.js';
import { companySourceMember, school, society } from './catalog.js';

const company = { slug: 'opt', name: '奥普特' };

/** 官网列表是完整的本地筛选表。已核实一条百度首页占位链接，无编号且无详情，禁止外跳。 */
function listIds(html: string): string[] {
  const cards = select(html, 'a.job-item');
  if (select(html, 'div.job-list').length !== 1 || !cards.length)
    throw new SourceError('parse_changed', '奥普特职位列表缺失。');
  return cards.flatMap((card) => {
    const href = attribute(card, 'href');
    if (href === 'https://www.baidu.com/' && text(card).trim().startsWith('运控销售经理'))
      return [];
    const id = /^\/content\/details217_(\d+)\.html$/u.exec(href ?? '')?.[1];
    if (!id || !text(card).includes('社会招聘'))
      throw new SourceError('parse_changed', '奥普特职位链接或招聘类别变化。');
    return [id];
  });
}

/** 固定同站详情路由，不使用页面上的投递与外链地址。 */
function detailUrl(id: string): string {
  if (!/^\d+$/u.test(id)) throw new SourceError('parse_changed', '奥普特职位编号无效。');
  return `https://www.optmv.com/content/details217_${id}.html`;
}

/** 只读取职位标题栏、岗位职责和任职要求，排除通用福利及联系方式。 */
function socialAdapter(): ReturnType<typeof createRequiredHtmlAdapter> {
  return createRequiredHtmlAdapter(companySourceMember, 'social', {
    listIds,
    detailUrl,
    parseDetail(html, id) {
      const title = select(html, 'h1.job-title')
        .flatMap((root) => descendants(root, 'span'))
        .map(text)[0]
        ?.trim();
      const meta = select(html, 'div.job-meta-row').map(text).join('\n');
      const sections = select(html, 'div.job-section')
        .map((root) =>
          text(root)
            .replace(/\s*\n\s*/gu, '\n')
            .trim(),
        )
        .filter((value) => /^(岗位职责|任职要求)/u.test(value));
      if (!title || !sections.length || !meta.includes('工作地点：'))
        throw new SourceError('parse_changed', '奥普特职位详情结构变化。');
      const published = /发布时间：(\d{4}-\d{2}-\d{2})/u.exec(meta)?.[1];
      return {
        externalJobId: id,
        title,
        detailUrl: detailUrl(id),
        description: sections.join('\n\n'),
        recruitmentCategory: 'social',
        locations: /工作地点：([^\r\n]+)/u.exec(meta)?.[1]?.trim().split(/[、/]/u) ?? [],
        educationText: /学历要求：([^\r\n]+)/u.exec(meta)?.[1]?.trim() ?? null,
        taxonomyText: /职位类型：([^\r\n]+)/u.exec(meta)?.[1]?.trim() ?? null,
        publishedAtMs: published ? Date.parse(`${published}T00:00:00+08:00`) : null,
      };
    },
  });
}

/** 大易校招和社招复用同一套件与官网职位字典，独立保留公司站的社招列表。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'opt.social': (registry) => {
      registry.register(socialAdapter());
    },
    'opt.campus': (registry) => {
      registry.register(
        createDayeeAdapter(
          company,
          'campus',
          { entryUrl: school, type: 1, postType: 'campus', direction: 'postTypeCode' },
          'opt.campus',
          true,
        ),
      );
    },
    'opt.social.dayee': (registry) => {
      registry.register(
        createDayeeAdapter(
          company,
          'social',
          { entryUrl: society, type: 2, postType: 'society', direction: 'postTypeCode' },
          'opt.social.dayee',
          true,
        ),
      );
    },
  },
};
