import { getWebContainer } from '../../../../src/server/container.js';
import { verifyMutationRequest } from '../../../../src/server/csrf.js';
import {
  badRequestResponse,
  conflictResponse,
  dataResponse,
  forbiddenResponse,
} from '../../../../src/server/http.js';
import { interviewErrorResponse } from '../../../../src/server/interview-http.js';

/** 编辑器打开时读取最新角色，不需要已有会话或在线任务宿主。 */
export async function GET(request: Request): Promise<Response> {
  try {
    const { aiPrompts } = (await getWebContainer()).services;
    return dataResponse(aiPrompts.list(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return interviewErrorResponse(error, request);
  }
}

/** 仅提交当前角色，跨窗口冲突时保留浏览器中的未保存文本。 */
export async function PATCH(request: Request): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const { aiPrompts } = (await getWebContainer()).services;
    if (!aiPrompts.update(await request.json()))
      return conflictResponse(
        'PROMPT_CHANGED',
        '提示词已在其他窗口修改，请复制草稿后重新打开。',
        {},
      );
    return dataResponse(aiPrompts.list());
  } catch (error) {
    if (error instanceof SyntaxError) return badRequestResponse('提示词请求格式无效。');
    return interviewErrorResponse(error, request);
  }
}
