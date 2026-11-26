import { createRetryableSingleton } from './retryable-singleton.js';

/** 跨 Next 启动 hook 与页面 bundle 共享一次初始化；槽位对象由调用方限定为同一进程。 */
export function processSingleton<T>(
  slot: { load?: () => Promise<T> },
  factory: () => Promise<T>,
): Promise<T> {
  // 1、先保存加载器再启动工厂，保证并发入口共用 Promise 和失败退避状态。
  slot.load ??= createRetryableSingleton(factory);
  return slot.load();
}
