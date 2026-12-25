import { getCompleteWebRuntime } from './web-queries.js';
import { getSharedWebRuntime } from './shared-web-runtime.js';
import type { WebApplicationContainer } from './write-runtime.js';

export {
  completeWebContainer,
  createLocalWebContainer,
  type WebApplicationContainer,
  type WebApplicationServices,
} from './write-runtime.js';

/** 完整业务入口复用查询实例的连接，并发请求共用一次扩展装配。 */
export async function getWebContainer(): Promise<WebApplicationContainer> {
  return getCompleteWebRuntime(await getSharedWebRuntime());
}

/** 写入口在发布工作前确认任务宿主可用，读页面不撤销显式停止。 */
export async function getWebMutationContainer(): Promise<WebApplicationContainer> {
  const container = await getWebContainer();
  // 独立临时浏览器夹具提供合成执行器，不能连接用户模型、邮箱或浏览器会话。
  await container.ensureTaskHost();
  return container;
}
