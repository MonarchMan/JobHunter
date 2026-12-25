import type { AiReplyExecutor } from '@jobhunter/user/ai/reply';
import type { AiWorkspaceRuntime } from './ai-workspace-runtime.js';
import { getSessionServices } from './ai-session-http.js';
import { processSingleton } from './process-singleton.js';
import { getSharedWebRuntime } from './shared-web-runtime.js';

/** 仅写路由导入此入口。发送、编辑与删除在同一工作区共享回复取消表。 */
export async function getReplyServices(): Promise<{
  services: AiWorkspaceRuntime;
  aiReplies: AiReplyExecutor;
}> {
  const services = await getSessionServices();
  const aiReplies = await processSingleton(services.replySlot, async () => {
    const { createAiReplyRuntime } = await import('./ai-reply-runtime.js');
    const { base } = await getSharedWebRuntime();
    return createAiReplyRuntime(base, services.aiSessions, services.aiPrompts);
  });
  return { services, aiReplies };
}
