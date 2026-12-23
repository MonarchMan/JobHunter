import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { isRecord, type BrowserJsonProtocol } from '../../shared/browser/json-protocol.js';

/** 阿里跨集团共用的职位接口，必须保留入口指定的集团范围。 */
export const alibabaBrowserJson: BrowserJsonProtocol = {
  method: 'POST',
  replay({ body, pageNumber, pageSize, categoryIds }) {
    body.pageIndex = pageNumber;
    if (categoryIds?.length) body.subCategories = categoryIds.join(',');
    if (pageSize !== undefined) body.pageSize = pageSize;
  },
  pagination(body, _query, request) {
    // 仅接收入口指定集团的列表，防止官网丢失筛选后将全集团职位视作本来源。
    const circle = new URL(request.url).searchParams.get('circleCodes');
    const circles = body.circleCodes;
    if (circle && (!Array.isArray(circles) || circles.length !== 1 || circles[0] !== circle))
      throw new SourceError('parse_changed', '阿里社招列表的业务集团筛选与入口不符。');
    return { limit: Number(body.pageSize), currentPage: Number(body.pageIndex) };
  },
  parse(body, pagination) {
    if (!isRecord(body) || !isRecord(body.content)) {
      throw new SourceError('parse_changed', 'Alibaba list response has no content object.');
    }
    // 官网越过最后一个满页时返回成功信封，分页字段归零且 datas 为 null。
    // 仅接受后续页的这一完整组合，避免将失败响应误判为无职位。
    const content = body.content;
    if (
      pagination.currentPage > 1 &&
      body.success === true &&
      content.datas === null &&
      content.totalCount === 0 &&
      content.pageSize === 0 &&
      content.currentPage === 0
    ) {
      return { items: [], total: 0, terminalWithoutTotal: true };
    }
    return { items: content.datas, total: content.totalCount };
  },
};
