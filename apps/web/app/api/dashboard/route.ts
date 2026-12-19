import { dataResponse, errorResponse } from '../../../src/server/http.js';
import { getWebQueries } from '../../../src/server/web-queries.js';

export const dynamic = 'force-dynamic';

/** 返回首页仪表盘聚合数据。 */
export async function GET(request: Request): Promise<Response> {
  try {
    const queries = await getWebQueries();
    return dataResponse(queries.dashboard.get());
  } catch (error) {
    return errorResponse(error, request);
  }
}
