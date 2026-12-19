import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { isRecord, listTotal, type BrowserJsonProtocol } from '../browser/json-protocol.js';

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
