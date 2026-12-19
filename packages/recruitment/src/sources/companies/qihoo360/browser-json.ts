import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { isRecord, type BrowserJsonProtocol } from '../../shared/browser/json-protocol.js';

/** 360 使用 page、limit 翻页并从响应顶层读取参考总数。 */
export const qihoo360BrowserJson: BrowserJsonProtocol = {
  method: 'POST',
  success: { code: '0' },
  replay({ body, pageNumber, pageSize }) {
    body.page = pageNumber;
    if (pageSize !== undefined) body.limit = pageSize;
  },
  pagination(body) {
    return { limit: Number(body.limit), currentPage: Number(body.page) };
  },
  parse(body) {
    if (!isRecord(body)) {
      throw new SourceError('parse_changed', '360 list response has no response object.');
    }
    return { items: body.data, total: body.count };
  },
};
