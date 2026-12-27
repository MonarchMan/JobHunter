import { dataResponse, errorResponse } from '../../../src/server/http.js';
import { getWebContainer } from '../../../src/server/container.js';
import { readDiagnostics } from '../../../src/server/task-list-page.js';
import { queryRecord } from '../../../src/server/job-query.js';

/** 返回任务与 Agent 运行诊断列表。 */
export async function GET(request: Request): Promise<Response> {
  try {
    const { services } = await getWebContainer();
    const query = new URL(request.url).searchParams;
    const { diagnostics } = await readDiagnostics(services, {
      ...queryRecord(query),
      status: query.getAll('status'),
    });
    return dataResponse(diagnostics, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error, request);
  }
}
