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
    replay({ body, pageNumber, pageSize, categoryIds }) {
      body.pageNum = pageNumber;
      if (pageSize !== undefined) body.pageSize = pageSize;
      if (categoryIds?.length) {
        body.postCode = categoryIds;
        body.postCodeList = categoryIds;
      }
    },
    pagination(body, _query, request) {
      // 只豁免与本轮目标完全一致的两组职类；官网原始首页及其他条件仍按空筛选校验。
      const ids = request.categoryIds;
      const matches = (value: unknown): boolean =>
        Array.isArray(value) && value.length === ids?.length && value.every((v, i) => v === ids[i]);
      const scoped = ids?.length && matches(body.postCode) && matches(body.postCodeList);
      const { pageNum, pageSize } = schema.parseRequest(
        scoped ? { ...body, postCode: [], postCodeList: [] } : body,
      );
      return { limit: pageSize, currentPage: pageNum };
    },
    parse(body) {
      const { records, total } = schema.parsePage(body);
      return { items: records, total };
    },
  };
}
