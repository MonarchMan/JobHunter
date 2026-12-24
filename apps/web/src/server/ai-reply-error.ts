import { PromptError } from '@jobhunter/user/ai/prompts/index';
import { AgentRuntimeError } from '@jobhunter/common/agent/errors';
import { AiReplyConflictError } from '@jobhunter/user/ai/service';

/** SSE 和 JSON 只返回预定义的安全文案，禁止透传网关、数据库及校验异常正文。 */
export function aiReplyFailure(error: unknown): { status: number; code: string; message: string } {
  if (error instanceof PromptError)
    return { status: 400, code: 'invalid_prompt', message: error.message };
  if (error instanceof AiReplyConflictError)
    return { status: 409, code: 'conflict', message: '会话已变化，请核对最新消息。' };
  const code = error instanceof AgentRuntimeError ? error.category : 'unknown';
  switch (code) {
    case 'configuration':
    case 'invalid_auth':
      return { status: 503, code, message: '请检查 AI 模型配置和访问凭据。' };
    case 'budget_exceeded':
      return { status: 422, code, message: '本轮对话超出预算，请缩短回答或新建会话。' };
    case 'invalid_output':
      return { status: 422, code, message: 'AI 回复未通过校验，请重新生成。' };
    case 'cancelled':
      return { status: 409, code, message: '本次生成已取消。' };
    case 'timeout':
      return { status: 504, code, message: '生成超时，请重新生成。' };
    case 'rate_limited':
      return { status: 429, code, message: '请求过于频繁，请稍后重新生成。' };
    case 'storage':
      return { status: 503, code, message: '调用记录保存失败，请检查本地存储。' };
    default:
      return { status: 503, code, message: 'AI 回复生成失败，请稍后重试。' };
  }
}
