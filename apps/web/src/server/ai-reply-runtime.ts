import { AiReplyExecutor } from '@jobhunter/user/ai/reply';
import type { AiSessionService } from '@jobhunter/user/ai/service';
import type { AiPromptService } from '@jobhunter/user/ai/prompts/index';
import { SqliteModelRequestRepository } from '@jobhunter/common/persistence/model-request-repository';
import { createAiModelResolver } from './ai-model-runtime.js';
import type { WebDataRuntime } from './web-data-runtime.js';

/** 按需装配此进程唯一的回复执行器，发送、编辑和删除共用同一取消表。 */
export function createAiReplyRuntime(
  { config, options, database }: WebDataRuntime,
  service: AiSessionService,
  prompts: AiPromptService,
): AiReplyExecutor {
  const modelRequests = new SqliteModelRequestRepository(database.client);
  return new AiReplyExecutor({
    service,
    prompts,
    getModel: createAiModelResolver(options.reloadConfig ?? (() => Promise.resolve(config))),
    saveRequest: (record) => {
      modelRequests.saveStandalone('ai.reply', record);
    },
    observeTiming: (timing) => {
      void import('./logging.js')
        .then(({ getWebLogger }) => getWebLogger())
        .then((logger) => {
          const { attempts, ...fields } = timing;
          const record = {
            ...fields,
            attempts: attempts.map(({ model, ...attempt }) => ({
              ...attempt,
              model: URL.canParse(model) ? '[redacted]' : model,
            })),
          };
          if (timing.outcome === 'completed' || timing.outcome === 'cancelled')
            logger.info('web.ai_reply_finished', record);
          else logger.warn('web.ai_reply_finished', record);
        })
        .catch(() => undefined);
    },
  });
}
