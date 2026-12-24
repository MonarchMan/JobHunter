import { DomainError } from '@jobhunter/common/domain';
import { PromptError } from '@jobhunter/user/ai/prompts/index';
import { ZodError } from 'zod';
import { badRequestResponse, conflictResponse, errorResponse } from './http.js';

/** 处理会话与提示词的边界错误，保持既有 HTTP 响应，不引入面经研究或任务模块。 */
export function sessionError(error: unknown, request: Request): Response | Promise<Response> {
  if (error instanceof PromptError) return badRequestResponse(error.message);
  if (error instanceof DOMException && error.name === 'AbortError')
    return conflictResponse('QUESTION_CANCELLED', '问题生成已取消，可以重新生成。', {});
  if (error instanceof DomainError)
    return conflictResponse('INTERVIEW_STATE_CHANGED', '当前状态不允许该操作，请刷新后重试。', {});
  if (error instanceof ZodError || error instanceof TypeError)
    return badRequestResponse('面试准备请求无效，请检查填写内容。');
  return errorResponse(error, request);
}
