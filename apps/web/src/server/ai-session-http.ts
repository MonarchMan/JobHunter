import { createAiWorkspaceRuntime, type AiWorkspaceRuntime } from './ai-workspace-runtime.js';
import { processSingleton } from './process-singleton.js';
import { getSharedWebRuntime } from './shared-web-runtime.js';

// 只保留当前模块已成功取得的服务引用。冷启动、并发和失败退避仍由共享槽管理。
let ready: AiWorkspaceRuntime | undefined;

/** 允许热态页面同步渲染，避免为已完成的装配再次挂起。每次请求仍重新读取用户数据。 */
export function currentSessionServices(): AiWorkspaceRuntime | undefined {
  return ready;
}

/** 会话接口复用首屏的会话装配，独立于来源协调与任务运行时。 */
export async function getSessionServices(): Promise<AiWorkspaceRuntime> {
  if (ready) return ready;
  const { base, aiSlot } = await getSharedWebRuntime();
  ready = await processSingleton(aiSlot, () => Promise.resolve(createAiWorkspaceRuntime(base)));
  return ready;
}
