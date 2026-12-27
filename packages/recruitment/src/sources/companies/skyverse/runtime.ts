import type { DomNode } from 'html-to-text';
import { SourceError, type SourceRequestContext } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import type { SourceChannel } from '../../catalog/types.js';
import { attribute, descendants, select, text } from '../../shared/official-portal/html.js';
import { parseChinaPublicationTime } from '../../shared/normalization/publication-time.js';
import type { InlineJobFields } from '../../shared/paged-json/adapter.js';
import {
  createRequiredJsonAdapter,
  type RequiredJsonConfig,
  type RequiredJsonProtocol,
} from '../../shared/required-json/adapter.js';
import { companySourceMember, skyverseChannels, skyverseList } from './catalog.js';

const host = 'job.skyverse.cn';

/** CSS 模块类名末尾带构建哈希，仅按类名的语义前缀判断。 */
function hasClass(node: DomNode, prefix: string): boolean {
  return (attribute(node, 'class') ?? '').split(' ').some((name) => name.startsWith(prefix + '-'));
}

/** 在同一官网栏目内核对实际页码、下一页和职位编号。页面右栏急招推荐不得混入列表。 */
function parseSkyverseList(
  html: string,
  channel: SourceChannel,
  page: number,
): Awaited<ReturnType<RequiredJsonProtocol['readPage']>> {
  const [heading] = select(html, 'title');
  const lists = select(html, 'div[class^="jobs-"]');
  const [list] = lists;
  const buttons = select(html, 'span.pagination-item');
  const current = buttons.find((node) => hasClass(node, 'active'));
  const next = buttons.find((node) => hasClass(node, 'next-page'));
  const { setting, label } = skyverseChannels[channel];
  if (
    !heading ||
    text(heading).trim() !== label + ' - 中科飞测' ||
    !list ||
    lists.length !== 1 ||
    !current ||
    Number(text(current)) !== page ||
    !next
  )
    throw new SourceError('parse_changed', '中科飞测栏目或分页导航已改变。');
  const hasNext = !hasClass(next, 'disabled');
  const expected = '/req/' + channel + '-list/?page=' + String(page + 1);
  if (
    attribute(next, 'onclick') !== (hasNext ? "javascript:location.href='" + expected + "'" : null)
  )
    throw new SourceError('parse_changed', '中科飞测下一页地址不连续。');
  const records = descendants(list, 'a').map((link) => {
    const href = attribute(link, 'href') ?? '';
    const match = /^\/req\/details\/\?settingId=(\d+)&id=(\d+)$/u.exec(href);
    if (!match?.[2] || match[1] !== setting)
      throw new SourceError('parse_changed', '中科飞测详情链接来源或职位编号不符。');
    return { id: match[2], category: channel === 'intern' ? ('internship' as const) : channel };
  });
  const rows = list.children.filter((child) => child.type === 'tag');
  if (!records.length || records.length !== rows.length)
    throw new SourceError('parse_changed', '中科飞测列表缺少可核实的职位链接。');
  return { records, hasNext, total: null };
}

/** 只读当前职位详情，首屏申请按钮确认编号，页尾申请按钮另核对原招聘栏目。 */
export function parseSkyverseDetail(
  html: string,
  id: string,
  channel: SourceChannel,
): Omit<InlineJobFields, 'detailUrl'> {
  const details = select(html, 'div[class^="job-details-"]');
  const [detail] = details;
  if (!detail || details.length !== 1)
    throw new SourceError('parse_changed', '中科飞测职位详情区不唯一。');
  const spans = descendants(detail, 'span');
  const divs = descendants(detail, 'div');
  const links = spans.filter((node) => hasClass(node, 'apply-btn-header'));
  const [link, footer] = links;
  const headerPath = '/req/apply/?id=' + id;
  const footerPath = '/req/apply/?settingId=' + skyverseChannels[channel].setting + '&id=' + id;
  const published = divs.find((node) => hasClass(node, 'top-info'));
  const title = divs.find((node) => hasClass(node, 'title'));
  const content = divs.find((node) => hasClass(node, 'list'));
  const nature = spans.find((node) => hasClass(node, 'status-item'));
  const places = spans
    .filter((node) => hasClass(node, 'location'))
    .map((node) => text(node).trim());
  // 官网有时保留完整的标题和正文容器，却没有填写内容。仅此情况按原站缺正文处理。
  const [label, body] = content?.children.filter((node) => node.type === 'tag') ?? [];
  if (
    !link ||
    attribute(link, 'onclick') !== "javascript:location.href='" + headerPath + "'" ||
    links.length > 2 ||
    (footer && attribute(footer, 'onclick') !== "javascript:location.href='" + footerPath + "'") ||
    !title ||
    !text(title).trim() ||
    !nature ||
    !label ||
    text(label).trim() !== '职位描述' ||
    body?.name !== 'div' ||
    !places.length
  )
    throw new SourceError('parse_changed', '中科飞测详情身份、工作地或正文不完整。');
  const description = text(body).trim();
  // 日期只从详情头部的发布时间读取，避免把正文或右栏推荐职位的时间误写入库。
  const date =
    published && /^发布时间[：:]\s*(\d{4}-\d{2}-\d{2})$/u.exec(text(published).trim())?.[1];
  return {
    externalJobId: id,
    applyUrl: 'https://' + host + (footer ? footerPath : headerPath),
    publishedAtMs: parseChinaPublicationTime(date),
    title: text(title).trim(),
    employmentType: text(nature).trim(),
    locations: places,
    description: description || '暂无',
    ...(!description ? { missingOfficialBody: true as const } : {}),
  };
}

/** 复用必需详情与分页生命周期，网络仅访问当前企业的官方域名。 */
function createAdapter(channel: SourceChannel): ReturnType<typeof createRequiredJsonAdapter> {
  const category = channel === 'intern' ? 'internship' : channel;
  const { setting } = skyverseChannels[channel];
  const detailUrl = (id: string): string =>
    'https://' + host + '/req/details/?settingId=' + setting + '&id=' + id;
  async function read(
    context: SourceRequestContext<RequiredJsonConfig>,
    url: string,
  ): Promise<string> {
    const result = await context.http.request<string>({
      sourceKey: 'skyverse.' + channel,
      requestId: context.requestId,
      timeoutMs: context.timeoutMs,
      signal: context.signal,
      url,
      allowedHosts: [host],
      responseType: 'text',
    });
    if (result.url !== url || typeof result.body !== 'string')
      throw new SourceError('parse_changed', '中科飞测招聘页面地址改变。');
    return result.body;
  }
  const adapter = createRequiredJsonAdapter({
    channel,
    company: { slug: 'skyverse', name: '中科飞测' },
    entryUrl: skyverseList(channel, 1),
    hosts: [host],
    pageSize: 20,
    detailUrl,
    async readPage(context, page) {
      return parseSkyverseList(await read(context, skyverseList(channel, page)), channel, page);
    },
    async readDetail(context, id) {
      if (!/^\d+$/u.test(id)) throw new SourceError('invalid_config', '中科飞测职位编号无效。');
      const url = detailUrl(id);
      return {
        ...parseSkyverseDetail(await read(context, url), id, channel),
        recruitmentCategory: category,
        detailUrl: url,
      };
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

/** 每个渠道独立跟踪覆盖，避免一个栏目的空缺影响其他栏目。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'skyverse.intern': (registry) => {
      registry.register(createAdapter('intern'));
    },
    'skyverse.campus': (registry) => {
      registry.register(createAdapter('campus'));
    },
    'skyverse.social': (registry) => {
      registry.register(createAdapter('social'));
    },
  },
};
