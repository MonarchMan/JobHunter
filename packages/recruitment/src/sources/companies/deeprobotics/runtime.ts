import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { attribute, descendants, select, text } from '../../shared/official-portal/html.js';
import type { InlineJobFields } from '../../shared/paged-json/adapter.js';
import {
  createRequiredJsonAdapter,
  type RequiredJsonProtocol,
} from '../../shared/required-json/adapter.js';
import { companySourceMember } from './catalog.js';

const host = 'www.deeprobotics.cn';
const origin = 'https://' + host;
/** 官网公开两个独立招聘栏目，暂无实习专栏。 */
type Channel = 'campus' | 'social';

/** 只允许官网数字编号生成详情链接，避免将路径或查询参数拼入请求。 */
function detailUrl(id: string): string {
  if (!/^\d+$/u.test(id)) throw new SourceError('parse_changed', '云深处职位编号无效。');
  return origin + '/recruit/detail/' + id + '.html';
}

/** 现有官网将所有职位一次返回。分页占位区若出现新控件，禁止将第一页当成全量。 */
export function parseDeepRoboticsList(
  html: string,
  category: Channel,
): Awaited<ReturnType<RequiredJsonProtocol['readPage']>> {
  const lists = select(html, 'div.recruit-list__body');
  const list = lists[0];
  if (!list || lists.length !== 1 || !/<!--\s*分页位置\s*-->\s*$/u.test(html))
    throw new SourceError('parse_changed', '云深处列表结构或分页控件发生变化。');
  const records = list.children
    .filter((node) => node.type === 'tag')
    .map((link) => {
      const href = attribute(link, 'href');
      const id = href?.match(/\/(\d+)\.html$/u)?.[1];
      if (
        link.name !== 'a' ||
        attribute(link, 'class') !== 'recruit-list__row' ||
        !id ||
        href !== detailUrl(id)
      )
        throw new SourceError('parse_changed', '云深处职位链接无效。');
      return { id, category };
    });
  if (!records.length) throw new SourceError('parse_changed', '云深处未确认空列表。');
  return { records, total: null, pageSize: records.length, hasNext: false };
}

/** 以规范链接和面包屑共同核对详情的职位身份与分区，忽略侧栏固定高亮的社招按钮。 */
export function parseDeepRoboticsDetail(
  html: string,
  id: string,
  category: Channel,
  entryUrl: string,
): InlineJobFields {
  const canonical = select(html, 'link[rel="canonical"]')[0];
  const breadcrumb = select(html, 'nav.breadcrumb')[0];
  const current = breadcrumb && descendants(breadcrumb, 'a').at(-1);
  if (
    !canonical ||
    attribute(canonical, 'href') !== detailUrl(id) ||
    !current ||
    attribute(current, 'href') !== entryUrl
  )
    throw new SourceError('parse_changed', '云深处详情身份或招聘栏目不符。');

  const title = select(html, 'h1.recruit-detail__title').map(text)[0]?.trim();
  const meta = select(html, 'div.recruit-detail__meta')[0];
  const fields = meta ? descendants(meta, 'span').map((node) => text(node).trim()) : [];
  const description = select(html, 'div.recruit-detail__txt')
    .map((node) => text(node).trim())
    .filter(Boolean)
    .join('\n\n');
  if (!title || !description || fields.length < 3)
    throw new SourceError('parse_changed', '云深处职位正文或字段缺失。');
  return {
    externalJobId: id,
    title,
    description,
    recruitmentCategory: category,
    detailUrl: detailUrl(id),
    locations: fields[1]?.split(/[/、]/u).filter(Boolean) ?? [],
    educationText: fields[2] === '' ? null : (fields[2] ?? null),
    provenance: {
      description: '官网工作职责和岗位要求',
      recruitmentCategory: '官网招聘分区和详情面包屑',
      locations: '官网详情标题栏',
    },
  };
}

/** 1、按官网表单 POST 读取完整列表。2、逐一核对独立详情，不复用 GET 返回的默认社招列表。 */
function createAdapter(channel: Channel): ReturnType<typeof createRequiredJsonAdapter> {
  const type = channel === 'campus' ? 'campus' : 'society';
  const entryUrl = origin + '/recruit/' + type + '.html';
  const key = 'deeprobotics.' + channel;
  const adapter = createRequiredJsonAdapter({
    company: { slug: 'deeprobotics', name: '云深处科技' },
    channel,
    entryUrl,
    hosts: [host],
    pageSize: 1,
    detailUrl,
    async readPage(context) {
      const response = await context.http.request<string>({
        sourceKey: key,
        requestId: context.requestId,
        signal: context.signal,
        timeoutMs: context.timeoutMs,
        url: origin + '/ajax/recruitList',
        allowedHosts: [host],
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', referer: entryUrl },
        body: new URLSearchParams({ type, page: '1' }).toString(),
        responseType: 'text',
      });
      return parseDeepRoboticsList(response.body, channel);
    },
    async readDetail(context, id) {
      const response = await context.http.request<string>({
        sourceKey: key,
        requestId: context.requestId,
        signal: context.signal,
        timeoutMs: context.timeoutMs,
        url: detailUrl(id),
        allowedHosts: [host],
        responseType: 'text',
      });
      return parseDeepRoboticsDetail(response.body, id, channel, entryUrl);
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

/** 按来源键注册云深处两个独立官方栏目。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'deeprobotics.campus': (registry) => {
      registry.register(createAdapter('campus'));
    },
    'deeprobotics.social': (registry) => {
      registry.register(createAdapter('social'));
    },
  },
};
