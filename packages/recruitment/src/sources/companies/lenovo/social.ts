import { SourceError, type SourceRequestContext } from '@jobhunter/recruitment/source-contracts';
import {
  normalizeJobTaxonomy,
  type CanonicalJobFamily,
} from '../../shared/normalization/job-taxonomy.js';
import { attribute, descendants, select, text } from '../../shared/official-portal/html.js';
import type { InlineJobFields } from '../../shared/paged-json/adapter.js';
import {
  createRequiredJsonAdapter,
  type RequiredJsonConfig,
  type RequiredJsonProtocol,
} from '../../shared/required-json/adapter.js';
import { socialEntry } from './catalog.js';

const host = 'jobs.lenovo.com';
const detailBase = 'https://jobs.lenovo.com/zh_CN/careers/JobDetail/';
const capacity = 10;

// 全球站的工作领域是英文枚举。Hardware Engineering 同时有开发、测试、项目管理岗位，
// Services、Engineering 等混合领域也不能直接等同于某一个方向。
const workAreas = new Map<string, CanonicalJobFamily>([
  ['Accounting/Finance', '职能'],
  ['Administrative', '职能'],
  ['Human Resources', '职能'],
  ['Legal', '职能'],
  ['Marketing', '市场'],
  ['Procurement', '供应链'],
  ['Product Management', '产品'],
  ['Research/Development', '研发'],
  ['Sales', '销售'],
  ['Sales Support', '销售'],
  ['Software Engineering', '研发'],
  ['Supply Chain', '供应链'],
]);

/** 标题能识别职责时保留细分方向，只有未知标题才采信精确匹配的门户大类。 */
function taxonomyText(title: string, area: string | undefined): string {
  if (!area || normalizeJobTaxonomy(title).jobFamily !== '其他') return title;
  return workAreas.get(area) ?? title;
}

/** 同一职位的标题路径可以改变，真正的职位身份是 JobDetail 末尾的门户编号。 */
function jobId(link: string | null): string {
  const id = link?.startsWith(detailBase)
    ? /^(?:[^/?#]+\/)?(\d+)$/u.exec(link.slice(detailBase.length))?.[1]
    : null;
  if (!id) throw new SourceError('parse_changed', '联想社招详情地址不符合门户格式。');
  return id;
}

/** 官网对固定中国站点及社会招聘筛选、页码和后续页均有独立回显。 */
export function readSocialPage(
  html: string,
  page: number,
): Awaited<ReturnType<RequiredJsonProtocol['readPage']>> {
  // 1、先确认回显的筛选值，防止跳回全球职位第一页。
  const options = select(html, 'option').filter((item) => attribute(item, 'selected') !== null);
  for (const [value, label] of [
    ['12016619', 'China'],
    ['327883', '社会招聘'],
  ] as const) {
    if (
      options.length !== 2 ||
      !options.some((item) => attribute(item, 'value') === value && text(item).trim() === label)
    )
      throw new SourceError('parse_changed', '联想社招站点或职位类型未正确回显。');
  }
  // 2、以页面的当前位置和下一页链接证明翻页，参考总数不参与终页判定。
  const offset = (page - 1) * capacity;
  const cards = select(html, 'article.article--result');
  const legend = select(html, 'div.list-controls__text__legend')[0];
  const next = select(html, 'a.paginationNextLink');
  // 官网将空状态渲染成唯一一张无链接的结果卡片，不能将任意空页或失效链接视为空表。
  if (cards.length === 1 && page === 1 && !next.length && legend && !text(legend).trim()) {
    const [card] = cards;
    if (card && text(card).trim() === '没有找到职位' && !descendants(card, 'a').length)
      return { records: [], total: 0, hasNext: false };
  }
  const records = cards.map((card) => {
    const title = descendants(card, 'h3')[0];
    const link = title && descendants(title, 'a')[0];
    const id = jobId(link ? attribute(link, 'href') : null);
    return { id, category: 'social' as const };
  });
  const range = legend && /^(\d+)-(\d+)\s*\/\s*(\d+)\+?\s+jobs?$/iu.exec(text(legend).trim());
  if (
    !range ||
    !records.length ||
    Number(range[1]) !== offset + 1 ||
    Number(range[2]) !== offset + records.length ||
    next.some(
      (item) => attribute(item, 'href') !== socialEntry + '&jobOffset=' + String(offset + capacity),
    )
  )
    throw new SourceError('parse_changed', '联想社招列表范围或翻页地址异常。');
  return { records, total: Number(range[3]), hasNext: next.length > 0 };
}

/** 详情只取职位正文板块，避开门户的公司介绍、分享链接及页脚。 */
export function readSocialDetail(html: string, id: string): InlineJobFields {
  const meta = select(html, 'meta[property="og:url"]')[0];
  const heading = select(html, 'h2.banner__text__title')[0];
  const section = select(html, 'article.article--details').find((article) => {
    const label = descendants(article, 'h3')[0];
    return label && /^职位描述和要求[:：]?$/u.test(text(label).trim());
  });
  if (!meta || jobId(attribute(meta, 'content')) !== id || !heading || !section)
    throw new SourceError('parse_changed', '联想社招详情身份或正文板块异常。');
  const fields = new Map<string, string>();
  for (const field of select(html, 'div.article__content__view__field')) {
    const match = /^(国家\/地区|市|工作领域)[:：]\s*(.*)$/u.exec(text(field).trim());
    if (match?.[1] && match[2]) fields.set(match[1], match[2].trim());
  }
  const title = text(heading).trim();
  const description = text(section)
    .trim()
    .replace(/^职位描述和要求[:：]?/u, '')
    .replace(/[ \t]+/gu, ' ')
    .replace(/\s*\n\s*/gu, '\n')
    .trim();
  if (!title || fields.get('国家/地区') !== '中国')
    throw new SourceError('parse_changed', '联想社招标题或国家信息异常。');
  const locations = (fields.get('市') ?? '')
    .replace(/（[^）]*）/gu, '')
    .split(/[,，、]/u)
    .map((city) => city.trim())
    .filter(Boolean);
  return {
    externalJobId: id,
    title,
    detailUrl: detailBase + id,
    recruitmentCategory: 'social',
    description: description || '暂无',
    ...(!description ? { missingOfficialBody: true } : {}),
    locations,
    taxonomyText: taxonomyText(title, fields.get('工作领域')),
    provenance: { description: '职位描述和要求', locations: '基本信息.市' },
  };
}

/** 跨站、重置筛选及异常跳转不得被当作合法的空列表。 */
async function readHtml(
  context: SourceRequestContext<RequiredJsonConfig>,
  url: string,
): Promise<string> {
  const response = await context.http.request<string>({
    url,
    allowedHosts: [host],
    sourceKey: 'lenovo.social',
    requestId: context.requestId,
    timeoutMs: context.timeoutMs,
    signal: context.signal,
    responseType: 'text',
  });
  if (response.url !== url || typeof response.body !== 'string')
    throw new SourceError('parse_changed', '联想社招官网请求发生跳转。');
  return response.body;
}

/** 全球站借用官方详情适配器的分页、限流、身份校验和详情缓存。 */
export function createLenovoSocialAdapter(): ReturnType<typeof createRequiredJsonAdapter> {
  const adapter = createRequiredJsonAdapter({
    company: { slug: 'lenovo', name: '联想' },
    channel: 'social',
    entryUrl: socialEntry,
    hosts: [host],
    pageSize: capacity,
    allowEmptyList: true,
    detailUrl: (id) => detailBase + id,
    async readPage(context, page) {
      const url = socialEntry + '&jobOffset=' + String((page - 1) * capacity);
      return readSocialPage(await readHtml(context, url), page);
    },
    async readDetail(context, id) {
      return readSocialDetail(await readHtml(context, detailBase + id), id);
    },
  });
  return {
    ...adapter,
    metadata: {
      ...adapter.metadata,
      capabilities: { ...adapter.metadata.capabilities, transport: 'html' },
    },
  };
}
