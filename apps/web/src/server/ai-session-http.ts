import { getSharedWebRuntime } from './web-queries.js';
import type { AiWorkspaceRuntime } from './ai-workspace-runtime.js';

/** 会话接口复用首屏的会话装配，独立于来源协调与任务运行时。 */
export async function getSessionServices(): Promise<AiWorkspaceRuntime> {
  const runtime = await getSharedWebRuntime();
  return runtime.aiWorkspace();
}
