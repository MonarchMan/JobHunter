import type { Clock } from '@jobhunter/common/domain';
import type { SqliteDatabaseHandle } from '@jobhunter/common/persistence/connection';
import { SettingsRegistry, SqliteSettingsStore } from '@jobhunter/recruitment/persistence/settings';
import { AiPromptService, roleOverrideSchema } from '@jobhunter/user/ai/prompts/index';

/** 组合根复用设置存储，角色的校验和默认值仍由 user 模块维护。 */
export function createAiPromptService(
  client: SqliteDatabaseHandle['client'],
  clock: Clock,
): AiPromptService {
  const keys = { interview: 'ai.prompt.interview', chat: 'ai.prompt.chat' };
  const registry = new SettingsRegistry(
    Object.values(keys).map((key) => ({ key, schemaVersion: '1', schema: roleOverrideSchema })),
  );
  const store = new SqliteSettingsStore(client, registry);
  return new AiPromptService({
    read: (type) => roleOverrideSchema.parse(store.get(keys[type])),
    replace(type, expected, value) {
      // 1、仅在短事务内比对并覆盖当前角色，流式偏好和另一角色保持独立。
      return client
        .transaction(() => {
          if (store.get(keys[type]) !== expected) return false;
          store.set(keys[type], value, clock.now());
          return true;
        })
        .immediate();
    },
  });
}
