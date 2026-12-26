import { AsyncLocalStorage } from 'node:async_hooks';

/** 领取网络许可前的等待与持有许可时长独立；解析计时可位于网络操作内部。 */
type TimingKey = 'pacingMs' | 'queueMs' | 'networkMs' | 'parseMs' | 'storageMs';
type MissReason = 'identity' | 'unmatched' | 'expired' | 'incomplete';
export type PlatformMetric =
  { key: TimingKey; elapsed: number } | { key: 'cacheMiss'; reason: MissReason };
type Receiver = (sample: PlatformMetric) => void;
const metrics = new AsyncLocalStorage<{ receive?: Receiver }>();

/** 同一个调试连接可以被多个任务使用，采样器只在发起操作的任务内有效。 */
export function observePlatformMetrics<T>(receive: Receiver, work: () => Promise<T>): Promise<T> {
  const state: { receive?: Receiver } = { receive };
  return metrics.run(state, async () => {
    try {
      return await work();
    } finally {
      delete state.receive;
    }
  });
}

/** 单调时钟取差，批量汇总时才对毫秒取整。 */
export function recordPlatformTiming(key: TimingKey, elapsed: number): void {
  if (Number.isFinite(elapsed) && elapsed >= 0) metrics.getStore()?.receive?.({ key, elapsed });
}

/** 未命中只上报固定分类，原始证据保留在仓储边界内。 */
export function recordPlatformCacheMiss(reason: MissReason): void {
  metrics.getStore()?.receive?.({ key: 'cacheMiss', reason });
}

/** 同步解析和仓储操作的失败路径也应计时，原异常继续向外传播。 */
function measure<T>(key: TimingKey, operation: () => T): T {
  const start = performance.now();
  try {
    return operation();
  } finally {
    recordPlatformTiming(key, performance.now() - start);
  }
}

/** 计量连接器同步解码及结构校验。 */
export function measurePlatformParse<T>(operation: () => T): T {
  return measure('parseMs', operation);
}

/** 计量当前任务的同步持久化操作。 */
export function measurePlatformStorage<T>(operation: () => T): T {
  return measure('storageMs', operation);
}
