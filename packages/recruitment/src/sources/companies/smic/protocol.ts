import { convert, type DomNode } from 'html-to-text';
import { z } from 'zod';
import { SourceError, canonicalizeOfficialUrl } from '@jobhunter/recruitment/source-contracts';
import type { SourceChannel } from '../../catalog/types.js';
import type { InlineJobFields } from '../../shared/paged-json/adapter.js';
import { parsePublic } from '../../shared/required-json/adapter.js';

export const smicHost = 'smics.zhiye.com';
const origin = `https://${smicHost}`;

/** 旧版门户的稳定身份和展示摘要，不存登录、投递及跟踪信息。 */
const summarySchema = z.object({
  id: z.string().regex(/^\d+$/u),
  title: z.string().trim().min(1),
  category: z.enum(['internship', 'campus', 'social']),
  sourceUrl: z.url(),
});
/** 完整列表页及官网提供的下一页证据。 */
export interface SmicListPage {
  readonly records: readonly z.infer<typeof summarySchema>[];
  readonly nextPage: number | null;
  readonly lastPage: number;
}

/** 复用已有 HTML 解析库，以指定元素读取 DOM；未匹配时禁止回退到整页。 */
function select(html: string, selector: string): DomNode[] {
  const result: DomNode[] = [];
  convert(html, {
    baseElements: { selectors: [selector], returnDomByDefault: false },
    selectors: [{ selector, format: 'capture' }],
    formatters: {
      capture: (element) => {
        result.push(element);
      },
    },
  });
  return result;
}

/** 遍历指定元素，不将 HTML 注释中的演示职位或脚本当作页面内容。 */
function descendants(element: DomNode, name: string): DomNode[] {
  return element.children.flatMap((child) =>
    child.type === 'tag'
      ? [...(child.name === name ? [child] : []), ...descendants(child, name)]
      : [],
  );
}

/** 提取已解析节点的纯文本，保留正文段落与换行。 */
function text(element: DomNode): string {
  if (element.type === 'text') return element.data ?? '';
  if (element.type !== 'tag') return '';
  if (element.name === 'br') return '\n';
  const body = element.children.map(text).join('');
  return ['p', 'div', 'li'].includes(element.name ?? '') ? `${body}\n` : body;
}

/** 属性来自 HTML 边界，显式检查类型后才用于路径或类别校验。 */
function attribute(element: DomNode, key: string): string | null {
  const value: unknown = (element.attribs as Record<string, unknown> | undefined)?.[key];
  return typeof value === 'string' ? value : null;
}

/** 缺少必要页面结构不能伪装成正常空列表。 */
function requireOne(elements: DomNode[], name: string): DomNode {
  if (elements.length !== 1 || !elements[0])
    throw new SourceError('parse_changed', `SMIC ${name} structure changed.`);
  return elements[0];
}

/** 三个官网分区各自提供稳定详情链接；实习保留带官方类别的跳转入口。 */
export function smicDetailUrl(channel: SourceChannel, id: string): string {
  return channel === 'intern' ? `${origin}/zpdetail/${id}` : `${origin}/${channel}xq?jobId=${id}`;
}

/** 校验两个旧版模板的列表与分页，只接受当前渠道的站内详情身份。 */
export function parseSmicList(html: string, channel: SourceChannel, page: number): SmicListPage {
  const intern = channel === 'intern';
  const container = requireOne(select(html, intern ? 'table.jobsTable' : 'div.zwm'), 'list');
  const category = intern ? 'internship' : channel;
  const records = descendants(container, 'a').map((anchor) => {
    const href = attribute(anchor, 'href');
    const url = new URL(href ?? '', origin);
    const id = intern
      ? /^\/zpdetail\/(\d+)$/u.exec(url.pathname)?.[1]
      : url.searchParams.get('jobId');
    if (
      !href ||
      !id ||
      url.hostname !== smicHost ||
      (!intern &&
        (url.pathname !== `/${channel}xq` ||
          url.searchParams.get('jc') !== (channel === 'campus' ? '2' : '1')))
    )
      throw new SourceError('parse_changed', 'SMIC list identity or channel changed.');
    const spans = descendants(anchor, 'span');
    return parsePublic(summarySchema, {
      id,
      category,
      title: intern ? text(anchor).trim() : text(requireOne(spans.slice(1, 2), 'job title')).trim(),
      sourceUrl: canonicalizeOfficialUrl(smicDetailUrl(channel, id), [smicHost]),
    });
  });
  // 1、分页容器必须存在；2、校验当前页；3、下一页必须连续且仍属于同一门户。
  const pager = requireOne(select(html, intern ? 'div.pager' : 'div.page.pt50'), 'pagination');
  const links = descendants(pager, 'a');
  const current = links.find((link) =>
    (attribute(link, 'class') ?? '').split(/\s+/u).includes('now'),
  );
  if (!intern && (!current || Number(text(current)) !== page))
    throw new SourceError('parse_changed', 'SMIC pagination did not advance.');
  let nextPage: number | null = null;
  const indices = [page];
  for (const link of links) {
    const href = attribute(link, 'href');
    if (!href || href === '#') continue;
    const url = new URL(href, origin);
    const index = Number(url.searchParams.get('PageIndex'));
    if (
      url.hostname !== smicHost ||
      url.pathname.replace(/\/$/u, '') !== `/${channel}` ||
      !Number.isSafeInteger(index) ||
      index < 1
    )
      throw new SourceError('parse_changed', 'SMIC pagination link changed.');
    indices.push(index);
    if (text(link).trim() === '下一页') nextPage = index;
  }
  const lastPage = Math.max(...indices);
  if ((nextPage !== null && nextPage !== page + 1) || (nextPage === null && lastPage !== page))
    throw new SourceError('parse_changed', 'SMIC next-page evidence is inconsistent.');
  if (!records.length && (page !== 1 || lastPage !== 1))
    throw new SourceError('parse_changed', 'SMIC advertised page has no jobs.');
  return { records, nextPage, lastPage };
}

/** 实习跳转页提供明确类别，仅读取固定官方路由，不执行网页脚本。 */
export function parseSmicInternRedirect(html: string, id: string): string {
  const category = attribute(requireOne(select(html, 'input#v'), 'category'), 'value');
  // 旧记录可能归在社会/校园模板，最终实习分类必须由详情的明确用工类型确认。
  const route =
    category === '社会招聘' ? 'social' : category === '校园招聘' ? 'campus' : 'overseas';
  const redirect = [
    ...html.matchAll(
      /window\.location\.href\s*=\s*["']\/(campus|social|overseas)xq\?jobId=["']\s*\+\s*(\d+)/gu,
    ),
  ].find((match) => match[1] === route);
  if (!['实习生招聘', '社会招聘', '校园招聘'].includes(category ?? '') || redirect?.[2] !== id)
    throw new SourceError('parse_changed', 'SMIC internship detail identity or category differs.');
  return `${origin}/${route}xq?jobId=${id}`;
}

/** 从职位区域取得完整正文与详情元数据，申请弹窗和站点页脚不参与归一化。 */
export function parseSmicDetail(html: string, channel: SourceChannel, id: string): InlineJobFields {
  const identity = /["']jobAdId["']\s*:\s*["'](\d+)["']/u.exec(html)?.[1];
  if (identity !== id) throw new SourceError('parse_changed', 'SMIC detail identity differs.');
  const heading = requireOne(select(html, 'div.xqtitle'), 'detail heading');
  const title = text(requireOne(descendants(heading, 'h2'), 'detail title')).trim();
  const bodies = select(html, 'div.xqm').map((element) => text(element).trim());
  if (bodies.length !== 2 || !bodies.some(Boolean))
    throw new SourceError('parse_changed', 'SMIC official job body is missing.');
  const info = requireOne(select(html, 'div.xqt'), 'detail metadata');
  const values = new Map(
    descendants(info, 'li').map((item) => {
      const label = descendants(item, 'span')[0];
      const value = descendants(item, 'b')[0];
      const content = value ? text(value).trim() : '';
      return [
        label
          ? text(label)
              .trim()
              .replace(/[:：]$/u, '')
              .trim()
          : '',
        content === '' ? null : content,
      ];
    }),
  );
  const employment = values.get('工作类型') ?? values.get('Job type') ?? null;
  // 官方分区已确认校招/社招；空用工字段保持未知，不能补造全职。
  // 实习分区包含历史跨模板跳转，必须有明确的实习用工证据。
  if (channel === 'intern' && employment !== '实习')
    throw new SourceError('parse_changed', 'SMIC detail recruitment category differs.');
  return {
    externalJobId: id,
    title,
    description: [bodies[0] && `岗位职责\n${bodies[0]}`, bodies[1] && `任职要求\n${bodies[1]}`]
      .filter(Boolean)
      .join('\n\n'),
    detailUrl: smicDetailUrl(channel, id),
    recruitmentCategory:
      employment === '实习' ? 'internship' : channel === 'intern' ? 'internship' : channel,
    locations: (values.get('工作地点') ?? values.get('Location') ?? '')
      .split(/[,，、;；]/u)
      .map((location) => location.trim())
      .filter(Boolean),
    employmentType: employment,
    educationText: values.get('职位学历') ?? values.get('Education') ?? null,
    taxonomyText: `${values.get('职位类别') ?? values.get('Job category') ?? ''} ${title}`,
    provenance: {
      description: '.xqm',
      locations: '.xqt 工作地点 / Location',
      recruitmentCategory:
        employment === '实习'
          ? '.xqt 工作类型 / Job type=实习（优先于列表分区）'
          : `/${channel} 官方分区`,
    },
  };
}
