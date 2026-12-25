import { processSingleton } from './process-singleton.js';
import type { WebQueries, WebQueryRuntime } from './query-runtime.js';
import { getSharedWebRuntime } from './shared-web-runtime.js';
import type { WebApplicationContainer } from './write-runtime.js';

/** 仅查询与完整容器共用这次扩展。会话入口不导入此模块，避免提前编译来源目录。 */
function queriesFor(
  runtime: Awaited<ReturnType<typeof getSharedWebRuntime>>,
): Promise<WebQueryRuntime> {
  return processSingleton(runtime.querySlot, async () => {
    const { loadQueryRuntime } = await import('./query-runtime.js');
    return loadQueryRuntime(runtime.base);
  });
}

/** 完整容器只扩展已通过来源校验的查询实例。 */
export async function getCompleteWebRuntime(
  runtime: Awaited<ReturnType<typeof getSharedWebRuntime>>,
): Promise<WebApplicationContainer> {
  const base = await queriesFor(runtime);
  return processSingleton(runtime.writeSlot, async () => {
    const { completeWebContainer } = await import('./write-runtime.js');
    return completeWebContainer(base);
  });
}

/** 独立入口仍等待渠道选择和来源对账。同库宿主直接读取查询投影。 */
export async function getWebQueries(): Promise<WebQueries> {
  const runtime = await getSharedWebRuntime();
  if (!runtime.base.options.sourcesInitializedByHost) await getCompleteWebRuntime(runtime);
  return (await queriesFor(runtime)).services;
}
