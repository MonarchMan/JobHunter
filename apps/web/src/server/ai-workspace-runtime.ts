import { AiSessionService } from '@jobhunter/user/ai/service';
import { SqliteAiSessionRepository } from '@jobhunter/user/persistence/ai-session-repository';
import type { AiReplyExecutor } from '@jobhunter/user/ai/reply';
import { createAiPromptService } from './ai-prompts.js';
import type { WebQueryRuntime } from './query-runtime.js';
import { createRetryableSingleton } from './retryable-singleton.js';

/** 共享会话用例与延迟加载的回复入口。 */
export interface AiWorkspaceRuntime {
  readonly aiSessions: AiSessionService;
  readonly aiPrompts: ReturnType<typeof createAiPromptService>;
  readonly settings: Pick<WebQueryRuntime['services']['settings'], 'get'>;
  replies(): Promise<AiReplyExecutor>;
}

/** 在共享连接上装配会话和角色；阅读与组织对话不加载模型执行器。 */
export function createAiWorkspaceRuntime(base: WebQueryRuntime): AiWorkspaceRuntime {
  const { config, database, clock, ids, profileRepository } = base;
  const aiSessions = new AiSessionService({
    repository: new SqliteAiSessionRepository(database.client),
    profiles: profileRepository,
    clock,
    ids,
  });
  const aiPrompts = createAiPromptService(database.client, clock, config.bootstrap.dataRoot.value);
  return {
    aiSessions,
    aiPrompts,
    settings: base.services.settings,
    replies: createRetryableSingleton(async () => {
      const { createAiReplyRuntime } = await import('./ai-reply-runtime.js');
      return createAiReplyRuntime(base, aiSessions, aiPrompts);
    }),
  };
}
