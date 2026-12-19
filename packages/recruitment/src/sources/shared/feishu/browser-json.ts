import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { isRecord, type BrowserJsonProtocol } from '../browser/json-protocol.js';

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
  pagination(_body, query) {
    const limit = Number(query.get('limit'));
    const offset = Number(query.get('offset'));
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
