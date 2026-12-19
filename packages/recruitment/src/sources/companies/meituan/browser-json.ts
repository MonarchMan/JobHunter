import { SourceError } from '@jobhunter/recruitment/source-contracts';
import {
  isRecord,
  listTotal,
  type BrowserJsonProtocol,
} from '../../shared/browser/json-protocol.js';

/** 美团首页要按实习招聘性质重读，同一职位以联合发布 ID 为身份。 */
export const meituanBrowserJson: BrowserJsonProtocol = {
  method: 'POST',
  replayFirstPage: true,
  success: { status: 1 },
  id: (raw) => raw.jobUnionId,
  replay({ body, pageNumber, pageSize, categoryIds }) {
    body.page = {
      ...(isRecord(body.page) ? body.page : {}),
      pageNo: pageNumber,
      ...(pageSize === undefined ? {} : { pageSize }),
    };
    body.jobType = [{ code: '2', subCode: [] }];
    if (categoryIds?.length) body.jfJgList = categoryIds.map((code) => ({ code, subCode: [] }));
  },
  pagination(body) {
    if (!isRecord(body.page)) {
      throw new SourceError('parse_changed', 'Meituan list request has no page object.');
    }
    return { limit: Number(body.page.pageSize), currentPage: Number(body.page.pageNo) };
  },
  parse(body, { currentPage, limit }, expectedOffset) {
    if (!isRecord(body) || !isRecord(body.data) || !isRecord(body.data.page)) {
      throw new SourceError('parse_changed', 'Meituan list response has no data/page object.');
    }
    const page = body.data.page;
    const total = listTotal(page.totalCount);
    // 美团末页恰好满页时，下一页成功响应的 list 为 null。页内缺失列表仍按协议异常处理。
    const pastLastPage =
      body.data.list === null &&
      body.status === 1 &&
      currentPage > 1 &&
      page.pageNo === currentPage &&
      page.pageSize === limit &&
      page.totalPage === currentPage - 1 &&
      total === expectedOffset;
    return { items: pastLastPage ? [] : body.data.list, total };
  },
};
