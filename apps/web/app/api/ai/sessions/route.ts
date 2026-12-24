import { sessionError } from '../../../../src/server/ai-session-error.js';
import { getSessionServices } from '../../../../src/server/ai-session-http.js';
import { verifyMutationRequest } from '../../../../src/server/csrf.js';
import { dataResponse, forbiddenResponse } from '../../../../src/server/http.js';

/** 列出持续可用的 AI 会话。 */
export async function GET(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    return dataResponse(
      (await getSessionServices()).aiSessions.list(
        params.get('q') ?? '',
        params.has('archived'),
        Number(params.get('offset')),
      ),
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
