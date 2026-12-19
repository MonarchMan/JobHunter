import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { isRecord, type BrowserJsonProtocol } from '../../shared/browser/json-protocol.js';

/** 小米在 URL 中分页，同一 jobId 可能有多个发布记录，只接受 jobPostId。 */
export const xiaomiBrowserJson: BrowserJsonProtocol = {
  method: 'GET',
  success: { code: '0' },
  id: (raw) => raw.jobPostId,
  replay({ query, pageNumber, pageSize }) {
    query.set('pageNum', String(pageNumber));
    if (pageSize !== undefined) query.set('pageSize', String(pageSize));
  },
  pagination(_body, query) {
    return { limit: Number(query.get('pageSize')), currentPage: Number(query.get('pageNum')) };
  },
  parse(body) {
    if (!isRecord(body) || !isRecord(body.data)) {
      throw new SourceError('parse_changed', 'Xiaomi list response has no data object.');
    }
    return { items: body.data.list, total: body.data.total };
  },
};
