import type { WebQueries } from './query-runtime.js';
import type { connectRevisions } from './revisions.js';
import type { WebApplicationContainer } from './write-runtime.js';
import type { AiWorkspaceRuntime } from './ai-workspace-runtime.js';
import { processSingleton } from './process-singleton.js';
import { createRetryableSingleton } from './retryable-singleton.js';

/** 进程内只发布一个基础装配；写运行时始终从它扩展，不再打开第二条连接。 */
interface SharedWebRuntime {
  readonly revisions: ReturnType<typeof connectRevisions>;
  readQueries(): Promise<WebQueries>;
  aiWorkspace(): Promise<AiWorkspaceRuntime>;
  complete(): Promise<WebApplicationContainer>;
}

const localSlot: { load?: () => Promise<SharedWebRuntime> } = {};

/** 生产启动钩子与页面跨 bundle 共享；开发使用模块缓存以保留热替换。 */
export function getSharedWebRuntime(): Promise<SharedWebRuntime> {
  const runtime = globalThis as typeof globalThis & { __jobhunterWebRuntime?: typeof localSlot };
  const slot =
    process.env.NODE_ENV === 'production' ? (runtime.__jobhunterWebRuntime ??= {}) : localSlot;
  return processSingleton(slot, async () => {
    // 启动钩子和页面由 Next 分别打包。仅首次创建实例的入口加载数据库和业务模块。
    const [{ loadQueryRuntime }, { connectRevisions }] = await Promise.all([
      import('./query-runtime.js'),
      import('./revisions.js'),
    ]);
    const base = await loadQueryRuntime();
    const complete = createRetryableSingleton(async () => {
      // 只加载基于现有连接的装配函数，避免重新进入容器入口。
      const { completeWebContainer } = await import('./write-runtime.js');
      return completeWebContainer(base);
    });
    const aiWorkspace = createRetryableSingleton(async () => {
      const { createAiWorkspaceRuntime } = await import('./ai-workspace-runtime.js');
      return createAiWorkspaceRuntime(base);
    });
    try {
      return {
        async readQueries() {
          // 独立环境仍在常规查询入口初始化来源计划。AI 不读取这些计划。
          if (!base.options.sourcesInitializedByHost) await complete();
          return base.services;
        },
        aiWorkspace,
        complete,
        revisions: connectRevisions(base),
      };
    } catch (error) {
      base.database.close();
      throw error;
    }
  });
}

/** 真实宿主只取查询投影；没有宿主代为初始化时，先等独立容器完成渠道选择和对账。 */
export async function getWebQueries(): Promise<WebQueries> {
  return (await getSharedWebRuntime()).readQueries();
}
