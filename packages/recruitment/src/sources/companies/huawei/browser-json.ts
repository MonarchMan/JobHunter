import { SourceError } from '@jobhunter/recruitment/source-contracts';
import {
  isRecord,
  listTotal,
  type BrowserJsonProtocol,
} from '../../shared/browser/json-protocol.js';
import { assertHuaweiEntry, huaweiCampusScopes } from './campus/scope.js';

/** 华为校招从 pageVO 取得参考总数，分页游标取自本次请求。 */
export const huaweiBrowserJson: BrowserJsonProtocol = {
  method: 'POST',
  replay({ body, pageNumber, pageSize, categoryIds }) {
    body.curPage = pageNumber;
    if (categoryIds?.length) body.categoryList = categoryIds;
    if (pageSize !== undefined) body.pageSize = pageSize;
  },
  pagination(body, _query, request) {
    // 1、空列表没有职位可供核对，先验证捕获的真实条件，再接受分页证据。
    const key = request.sourceKey;
    assertHuaweiEntry(key, request.url);
    const expected = huaweiCampusScopes[key].recruitmentType;
    // 官网默认校招仅提交 CAMPUS 场景，实习入口必须另带 INTERN 筛选。
    const types =
      body.recruitScenarioTag === 'CAMPUS' && !('recruitmentType' in body)
        ? []
        : body.recruitmentType;
    if (
      body.jobType !== 'CR' ||
      ('recruitScenarioTag' in body && body.recruitScenarioTag !== 'CAMPUS') ||
      !Array.isArray(types) ||
      types.length !== expected.length ||
      types[0] !== expected[0]
    )
      throw new SourceError('parse_changed', '华为列表请求与招聘入口不符。');
    return { limit: listTotal(body.pageSize), currentPage: listTotal(body.curPage) };
  },
  parse(body, { currentPage }) {
    if (!isRecord(body) || !isRecord(body.data) || !isRecord(body.data.pageVO)) {
      throw new SourceError('parse_changed', 'Huawei list response has no pageVO object.');
    }
    // 2、门户回传实际页号时也要与请求一致，避免重放返回缓存首页。
    const page = body.data.pageVO;
    if ('curPage' in page && listTotal(page.curPage) !== currentPage)
      throw new SourceError('parse_changed', '华为列表响应页码与请求不符。');
    return { items: body.data.result, total: body.data.pageVO.totalRows };
  },
};
