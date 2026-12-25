import { createAiWorkspaceRuntime, type AiWorkspaceRuntime } from './ai-workspace-runtime.js';
import { processSingleton } from './process-singleton.js';
import { getSharedWebRuntime } from './shared-web-runtime.js';

/** 会话接口复用首屏的会话装配，独立于来源协调与任务运行时。 */
export async function getSessionServices(): Promise<AiWorkspaceRuntime> {
  const { base, aiSlot } = await getSharedWebRuntime();
  return processSingleton(aiSlot, () => Promise.resolve(createAiWorkspaceRuntime(base)));
}
