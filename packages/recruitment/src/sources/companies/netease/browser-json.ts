import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { isRecord, type BrowserJsonProtocol } from '../../shared/browser/json-protocol.js';

/** 网易接口以 200 表示业务成功，岗位方向按官网分类编码并集重放。 */
export const neteaseBrowserJson: BrowserJsonProtocol = {
  method: 'POST',
  success: { code: '200' },
  replay({ body, pageNumber, pageSize, categoryIds }) {
    body.currentPage = pageNumber;
    if (categoryIds?.length) body.postType = categoryIds.join(',');
    if (pageSize !== undefined) body.pageSize = pageSize;
  },
  pagination(body) {
    return { limit: Number(body.pageSize), currentPage: Number(body.currentPage) };
  },
  parse(body) {
    if (!isRecord(body) || !isRecord(body.data)) {
      throw new SourceError('parse_changed', 'NetEase list response has no data object.');
    }
    return { items: body.data.list, total: body.data.total };
  },
};
