import type { BrowserJsonProtocol } from '../../shared/browser/json-protocol.js';
import { bilibiliCampusProtocol } from './campus/schemas.js';
import { parseBilibiliSocialPage, parseBilibiliSocialRequest } from './social/schemas.js';

/** B 站的业务状态、请求筛选及职位性质由对应渠道校验，容量只取请求值。 */
export function bilibiliBrowserJson(channel: 'social' | 'campus' | 'intern'): BrowserJsonProtocol {
  const schema =
    channel === 'social'
      ? { parsePage: parseBilibiliSocialPage, parseRequest: parseBilibiliSocialRequest }
      : bilibiliCampusProtocol(channel);
  return {
    method: 'POST',
    success: 'validated',
    replay({ body, pageNumber, pageSize }) {
      body.pageNum = pageNumber;
      if (pageSize !== undefined) body.pageSize = pageSize;
    },
    pagination(body) {
      const { pageNum, pageSize } = schema.parseRequest(body);
      return { limit: pageSize, currentPage: pageNum };
    },
    parse(body) {
      const { records, total } = schema.parsePage(body);
      return { items: records, total };
    },
  };
}
