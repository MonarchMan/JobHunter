import { idSchema } from '@jobhunter/common/domain';
import {
  badRequestResponse,
  dataResponse,
  errorResponse,
  notFoundResponse,
} from '../../../../../src/server/http.js';
import { getWebQueries } from '../../../../../src/server/web-queries.js';

/** 来源详情只读取当前物理来源的职位统计，独立于公司列表分页。 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const id = idSchema('JobSource').safeParse((await context.params).id);
  if (!id.success) return badRequestResponse('来源标识无效。');
  try {
    const { webSources } = await getWebQueries();
    const counts = webSources.jobCounts(id.data);
    if (!counts) return notFoundResponse('来源不存在。');
    return dataResponse(counts, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error, request);
  }
}
