import { sessionError } from '../../../../src/server/ai-session-error.js';
import {
  currentSessionServices,
  getSessionServices,
} from '../../../../src/server/ai-session-http.js';
import { verifyMutationRequest } from '../../../../src/server/csrf.js';
import {
  badRequestResponse,
  dataResponse,
  forbiddenResponse,
} from '../../../../src/server/http.js';

/** 固定路由承接索引和首次选择的最近一页，翻页、导出与写操作仍使用原会话地址。 */
export async function GET(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    const detail = params.get('detail');
    if (detail !== null && (!detail.trim() || params.size !== 1)) return badRequestResponse();
    const { aiSessions } = currentSessionServices() ?? (await getSessionServices());
    if (detail !== null) return dataResponse(aiSessions.detail(detail, Number.MAX_SAFE_INTEGER));
    return dataResponse(
      aiSessions.list(params.get('q') ?? '', params.has('archived'), Number(params.get('offset'))),
    );
  } catch (error) {
    return sessionError(error, request);
  }
}
/** 会话组织和项目设置不涉及模型。 */
export async function PATCH(request: Request): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const { aiSessions } = await getSessionServices();
    const change: unknown = await request.json();
    if (new URL(request.url).searchParams.has('project')) {
      aiSessions.changeProject(change);
      return dataResponse(aiSessions.projects());
    }
    return dataResponse(aiSessions.update(change));
  } catch (error) {
    return sessionError(error, request);
  }
}
