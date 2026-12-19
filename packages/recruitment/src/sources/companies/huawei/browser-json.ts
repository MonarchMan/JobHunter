import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { isRecord, type BrowserJsonProtocol } from '../../shared/browser/json-protocol.js';

/** 华为校招从 pageVO 取得参考总数，分页游标取自本次请求。 */
export const huaweiBrowserJson: BrowserJsonProtocol = {
  method: 'POST',
  replay({ body, pageNumber, pageSize }) {
    body.curPage = pageNumber;
    if (pageSize !== undefined) body.pageSize = pageSize;
  },
  pagination(body) {
    return { limit: Number(body.pageSize), currentPage: Number(body.curPage) };
  },
  parse(body) {
    if (!isRecord(body) || !isRecord(body.data) || !isRecord(body.data.pageVO)) {
      throw new SourceError('parse_changed', 'Huawei list response has no pageVO object.');
    }
    return { items: body.data.result, total: body.data.pageVO.totalRows };
  },
};
