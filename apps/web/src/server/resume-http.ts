import { ResumeDraftConflictError, ResumeTemplateNotFoundError } from '@jobhunter/user/profile';
import { ZodError } from 'zod';
import { badRequestResponse, conflictResponse, errorResponse, notFoundResponse } from './http.js';

/** 将简历导入与编辑领域错误转换为 HTTP 响应。 */
export function resumeErrorResponse(
  error: unknown,
  request: Request,
): Response | Promise<Response> {
  if (error instanceof ResumeDraftConflictError) {
    return conflictResponse('RESUME_DRAFT_CONFLICT', error.message, {
      currentRevision: error.currentRevision,
    });
  }
  if (error instanceof ResumeTemplateNotFoundError) return notFoundResponse(error.message);
  if (error instanceof ZodError || error instanceof TypeError) {
    return badRequestResponse(error instanceof TypeError ? error.message : '简历制作请求无效。');
  }
  return errorResponse(error, request);
}
