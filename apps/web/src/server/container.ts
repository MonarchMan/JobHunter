import { getCompleteWebRuntime } from './web-queries.js';
import { getSharedWebRuntime } from './shared-web-runtime.js';
import type { WebApplicationContainer } from './write-runtime.js';

// 页面与接口可来自不同分块。只转出类型，避免取得已初始化的容器时再次加载整套写服务。
export type { WebApplicationContainer, WebApplicationServices } from './write-runtime.js';

// 开发模式的页面和接口各有模块缓存。随 HEAD / OPTIONS 预热加载代码，不提前创建写容器。
if (process.env.NODE_ENV === 'development' && process.env.JOBHUNTER_INITIALIZED_SOURCE_ROOT) {
  void import('./write-runtime.js').catch(() => {
    // 正常请求仍由共享装配按需加载并处理失败。
    console.warn('[Web] 写服务模块未预热，将在访问时加载');
  });
}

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
