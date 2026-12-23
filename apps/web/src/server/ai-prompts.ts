import type { Clock } from '@jobhunter/common/domain';
import type { SqliteDatabaseHandle } from '@jobhunter/common/persistence/connection';
import { AiPromptService } from '@jobhunter/user/ai/prompts/index';
import { localAiPromptStore } from '@jobhunter/user/persistence/local-ai-prompts';
/** 装配工作区共享的本地角色存储。 */
export function createAiPromptService(
  client: SqliteDatabaseHandle['client'],
  clock: Clock,
  root: string,
): AiPromptService {
  return new AiPromptService(localAiPromptStore(client, clock, root));
}
