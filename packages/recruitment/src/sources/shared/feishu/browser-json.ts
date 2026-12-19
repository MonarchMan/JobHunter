import {
  SourceError,
  type SourcePageCollection,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import {
  collectJsonListPages,
  isRecord,
  listTotal,
  type BrowserJsonProtocol,
  type BrowserListPage,
} from '../browser/json-protocol.js';

/** 飞书同时在 URL 和 POST 声明分页，不能让缺失的首页偏移被隐式转换为零。 */
function readCursor(
  query: URLSearchParams,
  body: Record<string, unknown>,
  name: 'offset' | 'limit',
): number {
  const values = query.getAll(name);
  const value = listTotal(values[0]);
  if (
    values.length !== 1 ||
    !Number.isSafeInteger(value) ||
    value < (name === 'offset' ? 0 : 1) ||
    value !== listTotal(body[name])
  ) {
    throw new SourceError('parse_changed', `Feishu list pagination has invalid ${name}.`);
  }
  return value;
}

/** 飞书 ATS 同时在 URL 和请求体传偏移，缺少显式详情地址时使用列表入口还原。 */
export const atsBrowserJson: BrowserJsonProtocol = {
  method: 'POST',
  success: { code: '0' },
  replay({ query, body, offset, pageSize }) {
    query.set('offset', String(offset));
    body.offset = offset;
    if (pageSize !== undefined) {
      query.set('limit', String(pageSize));
      body.limit = pageSize;
    }
  },
  pagination(body, query) {
    const limit = readCursor(query, body, 'limit');
    const offset = readCursor(query, body, 'offset');
    return { limit, offset, currentPage: Math.floor(offset / limit) + 1 };
  },
  parse(body) {
    if (!isRecord(body) || !isRecord(body.data)) {
      throw new SourceError('parse_changed', 'Browser list response has no data object.');
    }
    return { items: body.data.job_post_list, total: body.data.count };
  },
  detailUrl(requestUrl, id) {
    const url = new URL(requestUrl);
    const basePath = url.pathname.replace(/\/list\/?$/, '').replace(/\/$/, '');
    url.pathname = `${basePath}/${id}/detail`;
    url.search = '';
    url.hash = '';
    return url.toString();
  },
};

/** 分区声明仅适用于官方提供两种互补招聘性质、但没有逐条返回该字段的门户。 */
export async function collectFeishuPartition(
  request: SourcePageCollectionRequest,
  read: (page: number, offset: number, recruitmentId?: string) => Promise<BrowserListPage>,
  currentUrl: () => string,
): Promise<SourcePageCollection> {
  const pair = request.feishuRecruitment;
  if (
    request.responseShape !== 'ats-job-posts' ||
    !pair ||
    pair.selected === pair.other ||
    ![pair.selected, pair.other].every((id) => /^\d+$/u.test(id))
  )
    throw new SourceError('invalid_config', '飞书招聘性质分区配置无效。');
  // 1、每个分区重放自己的首页并沿用采集间隔。探针只读取本分区样本，不能触发下架。
  const scan = async (
    scope: SourcePageCollectionRequest,
    id?: string,
  ): Promise<SourcePageCollection> =>
    collectJsonListPages(
      atsBrowserJson,
      scope,
      await read(1, 0, id),
      (page, offset) => read(page, offset, id),
      currentUrl,
    );
  if (request.probe) return scan(request, pair.selected);
  // 2、仅保留原始集合和互补分区的编号，避免将辅助查询的岗位交付给同步任务。
  const inventory = new Set<string>();
  const other = new Set<string>();
  const collectIds = async (ids: Set<string>, id?: string): Promise<void> => {
    const result = await scan(
      {
        ...request,
        onPage(page) {
          for (const row of page.records) ids.add(String(row.id));
          return Promise.resolve();
        },
      },
      id,
    );
    if (result.coverage !== 'complete')
      throw new SourceError('parse_changed', '飞书招聘性质校验列表不完整。');
  };
  await collectIds(inventory);
  await collectIds(other, pair.other);
  for (const id of other) {
    if (!inventory.delete(id))
      throw new SourceError('parse_changed', '飞书互补分区出现总表之外的职位。');
  }
  // 3、只在职位集合互斥且并集完整时确认覆盖，官网总数与实际差异不单独触发告警。
  const { onPage, ...buffered } = request;
  const result = await scan(buffered, pair.selected);
  const selected = new Set<string>();
  for (const page of result.pages) {
    for (const row of page.records) {
      const type = row.recruit_type;
      if (type != null && (!isRecord(type) || type.id !== pair.selected))
        throw new SourceError('parse_changed', '飞书职位性质与所选分区不符。');
      selected.add(String(row.id));
    }
  }
  if (inventory.size !== selected.size || [...selected].some((id) => !inventory.has(id)))
    throw new SourceError('parse_changed', '飞书招聘性质分区有重叠或缺失。');
  if (!onPage) return result;
  for (const page of result.pages) await onPage(page);
  return { ...result, pages: [] };
}
