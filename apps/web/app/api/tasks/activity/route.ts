import { getWebContainer } from '../../../../src/server/container.js';
import { dataResponse, errorResponse } from '../../../../src/server/http.js';

/** 探测本地提交，不查询任务正文、运行详情或用量账本。 */
export async function GET(request: Request): Promise<Response> {
  try {
    return dataResponse((await getWebContainer()).services.activity(), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return errorResponse(error, request);
  }
}
