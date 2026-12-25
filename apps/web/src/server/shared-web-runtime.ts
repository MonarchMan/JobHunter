import type { AiWorkspaceRuntime } from './ai-workspace-runtime.js';
import { loadWebDataRuntime, type WebDataRuntime } from './web-data-runtime.js';
import { processSingleton } from './process-singleton.js';
import type { WebQueryRuntime } from './query-runtime.js';
import { connectRevisions } from './revisions.js';
import type { WebApplicationContainer } from './write-runtime.js';

/** 同一个基础装配持有连接和扩展槽。各入口只提供自己需要的装配函数。 */
interface SharedWebRuntime {
  readonly base: WebDataRuntime;
  readonly querySlot: { load?: () => Promise<WebQueryRuntime> };
  readonly revisions: ReturnType<typeof connectRevisions>;
  readonly writeSlot: { load?: () => Promise<WebApplicationContainer> };
  readonly aiSlot: { load?: () => Promise<AiWorkspaceRuntime> };
}

const localSlot: { load?: () => Promise<SharedWebRuntime> } = {};

/** 生产启动钩子与页面跨 bundle 共享。开发模式使用模块缓存以保留热替换。 */
export function getSharedWebRuntime(): Promise<SharedWebRuntime> {
  const runtime = globalThis as typeof globalThis & { __jobhunterWebRuntime?: typeof localSlot };
  const slot =
    process.env.NODE_ENV === 'production' ? (runtime.__jobhunterWebRuntime ??= {}) : localSlot;
  return processSingleton(slot, async () => {
    // 预热只加载共享模块，首次业务请求才打开连接并注册变更通知。
    const base = await loadWebDataRuntime();
    try {
      return { base, revisions: connectRevisions(base), querySlot: {}, writeSlot: {}, aiSlot: {} };
    } catch (error) {
      base.database.close();
      throw error;
    }
  });
}
