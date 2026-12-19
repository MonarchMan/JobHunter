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
  parse(body) {
    if (!isRecord(body) || !isRecord(body.content)) {
      throw new SourceError('parse_changed', 'Alibaba list response has no content object.');
    }
    return { items: body.content.datas, total: body.content.totalCount };
  },
};
