import { isDeepStrictEqual } from 'node:util';
import { AgentRuntimeError, type ModelClient } from '@jobhunter/common/agent';
import type { AppConfig } from '@jobhunter/common/config/index';
import {
  createConfiguredModelClient,
  modelClientOptions,
  type ConfiguredModelClientInput,
} from '@jobhunter/common/models';

/** 每轮读取已保存的设置，仅在构造参数变化时重建客户端，保留已有协议协商结果。 */
export function createAiModelResolver(
  loadConfig: () => Promise<AppConfig>,
): () => Promise<ModelClient | null> {
  let current: { options: ConfiguredModelClientInput; client: ModelClient } | undefined;
  return async () => {
    const config = await loadConfig().catch(() => {
      throw new AgentRuntimeError('configuration', 'Failed to read the current model settings.');
    });
    const options = modelClientOptions(config);
    if (!options) {
      current = undefined;
      return null;
    }
    if (!current || !isDeepStrictEqual(current.options, options))
      current = { options, client: createConfiguredModelClient(options) };
    return current.client;
  };
}
