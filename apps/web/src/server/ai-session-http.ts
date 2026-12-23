import { getSharedWebRuntime } from './web-queries.js';
import type { WebApplicationServices } from './write-runtime.js';

/** 会话接口复用面试页已装配的服务，避免在 API 入口重复加载完整写入模块。 */
export async function getSessionServices(): Promise<
  Pick<WebApplicationServices, 'aiPrompts' | 'aiSessions' | 'aiReplies' | 'settings'>
> {
  const runtime = await getSharedWebRuntime();
  return (await runtime.complete()).services;
}

/** 仅失败时加载面经研究与任务相关的错误映射。 */
export async function sessionError(error: unknown, request: Request): Promise<Response> {
  const { interviewErrorResponse } = await import('./interview-http.js');
  return interviewErrorResponse(error, request);
}
