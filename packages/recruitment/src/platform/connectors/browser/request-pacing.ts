import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { recordPlatformTiming } from '../../application/platform-metrics.js';

/** 宿主的在途网络额度，独立于会话、关键词与单个平台的等待时间。 */
export interface PlatformNetwork {
  run<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T>;
}

/** 按平台限制主动请求的开始时间，等待时不占宿主网络名额。 */
export class PlatformRequestPacer implements PlatformNetwork {
  readonly #interval: number;
  #lastAt: number | null = null;

  public constructor(
    intervalMs = 0,
    private readonly now: () => number = Date.now,
    private readonly network?: PlatformNetwork,
  ) {
    this.#interval = z.number().int().min(0).max(60_000).parse(intervalMs);
  }

  /** 等待间隔时不持有网络名额，排队后按实际发送时刻重新计时。 */
  public async run<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T> {
    signal.throwIfAborted();
    if (!this.#interval) return this.#withPermit(signal, operation);
    // 1、获取许可前等待，取消或取不到许可都不会提前扣除下次配额。
    const deferred = Symbol();
    const send = (): Promise<T | typeof deferred> => {
      signal.throwIfAborted();
      // 2、排队期间同平台可能已发送请求，先归还名额再重新等待。
      const now = this.now();
      if (this.#lastAt !== null && now - this.#lastAt < this.#interval)
        return Promise.resolve(deferred);
      this.#lastAt = now;
      return operation();
    };
    for (;;) {
      if (this.#lastAt !== null) {
        const remaining = this.#interval - (this.now() - this.#lastAt);
        if (remaining > 0) {
          const started = performance.now();
          try {
            await delay(remaining, undefined, { signal });
          } finally {
            recordPlatformTiming('pacingMs', performance.now() - started);
          }
        }
      }
      const result = await this.#withPermit(signal, send);
      if (result !== deferred) return result;
    }
  }

  /** 用单调时钟分开统计等候许可与持有许可的耗时，失败或取消时也保留已耗时间。 */
  async #withPermit<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T> {
    // 1、协议会话可委托平台共享的节流器，最接近网络许可的一层负责统计，避免重复。
    if (this.network instanceof PlatformRequestPacer) return this.network.run(signal, operation);
    const queue = { started: performance.now(), entered: false };
    const run = async (): Promise<T> => {
      queue.entered = true;
      const started = performance.now();
      if (this.network) recordPlatformTiming('queueMs', started - queue.started);
      try {
        return await operation();
      } finally {
        recordPlatformTiming('networkMs', performance.now() - started);
      }
    };
    if (!this.network) return run();
    try {
      return await this.network.run(signal, run);
    } finally {
      // 2、排队期间取消不会进入回调，不产生请求耗时。
      if (!queue.entered) recordPlatformTiming('queueMs', performance.now() - queue.started);
    }
  }
}
