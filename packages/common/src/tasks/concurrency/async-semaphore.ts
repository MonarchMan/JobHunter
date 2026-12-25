import {
  TokenBucketSourceRateLimitGate,
  type SourceRateLimitPolicy,
} from './source-token-bucket.js';

/** 同一个来源的所有线程共享请求速率和突发额度。 */
export type NetworkSource = SourceRateLimitPolicy & { readonly key: string };

/** 应用层数据结构或端口契约。 */
interface QueuedPermit {
  readonly signal: AbortSignal;
  readonly resolve: (release: () => void) => void;
  readonly reject: (error: AsyncSemaphoreCancelledError) => void;
  readonly cancel: () => void;
}

/** 信号量等待被取消时抛出的错误。 */
export class AsyncSemaphoreCancelledError extends Error {
  public constructor() {
    super('Semaphore wait was cancelled.');
    this.name = 'AsyncSemaphoreCancelledError';
  }
}

/** FIFO、支持取消的异步信号量，不阻塞执行线程。 */
export class AsyncSemaphore {
  readonly #capacity: number;
  readonly #queue: QueuedPermit[] = [];
  readonly #sources = new Map<
    string,
    { policy: SourceRateLimitPolicy; gate: TokenBucketSourceRateLimitGate }
  >();
  #active = 0;

  public constructor(capacity: number) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) {
      throw new TypeError('Semaphore capacity must be a positive integer.');
    }
    this.#capacity = capacity;
  }

  /** 在持有网络名额的浏览器会话内翻页，只消耗来源令牌。 */
  public beforeSourceRequest(
    sourceKey: string,
    policy: SourceRateLimitPolicy,
    signal: AbortSignal,
  ): Promise<void> {
    return this.#sourceGate(sourceKey, policy).beforeRequest({
      sourceKey,
      signal,
      minimumIntervalMs: policy.minimumIntervalMs,
    });
  }

  /** 相同键不能以不同速率重复注册，避免跨线程放大来源额度。 */
  #sourceGate(key: string, policy: SourceRateLimitPolicy): TokenBucketSourceRateLimitGate {
    const current = this.#sources.get(key);
    if (current) {
      if (
        current.policy.requestsPerMinute !== policy.requestsPerMinute ||
        current.policy.burst !== policy.burst
      )
        throw new Error('Conflicting source rate policy');
      return current.gate;
    }
    const gate = new TokenBucketSourceRateLimitGate(new Map([[key, policy]]));
    this.#sources.set(key, { policy, gate });
    return gate;
  }

  /** 线程池只在全局许可用尽时受网络阻塞，单个来源等待令牌不能阻止其他来源扩容。 */
  public get saturated(): boolean {
    return this.#active >= this.#capacity;
  }

  public get activeCount(): number {
    return this.#active;
  }

  public get queuedCount(): number {
    return this.#queue.length;
  }

  /** 获取许可后执行操作，并在成功、失败或取消时释放许可。 */
  public async run<T>(
    signal: AbortSignal,
    operation: () => Promise<T>,
    source?: NetworkSource,
  ): Promise<T> {
    let release: (() => void) | undefined;
    try {
      // 1、来源等待不能挤占其他来源的网络名额。无来源限制的操作直接进入全局队列。
      if (source) {
        await this.#sourceGate(source.key, source).beforeRequest({
          sourceKey: source.key,
          minimumIntervalMs: source.minimumIntervalMs,
          signal,
          reserve: async () => {
            release = await this.#acquire(signal);
            return release;
          },
        });
      } else release = await this.#acquire(signal);
      // 2、许可交接期间可能取消，调用前再核对一次。
      if (signal.aborted) throw new AsyncSemaphoreCancelledError();
      return await operation();
    } finally {
      release?.();
    }
  }

  /** 处理应用类内部的辅助逻辑。 */
  #acquire(signal: AbortSignal): Promise<() => void> {
    if (signal.aborted) return Promise.reject(new AsyncSemaphoreCancelledError());
    if (this.#active < this.#capacity) {
      this.#active += 1;
      return Promise.resolve(this.#releasePermit());
    }

    return new Promise<() => void>((resolve, reject) => {
      const item: QueuedPermit = {
        signal,
        resolve,
        reject,
        cancel: () => {
          const index = this.#queue.indexOf(item);
          if (index < 0) return;
          this.#queue.splice(index, 1);
          signal.removeEventListener('abort', item.cancel);
          reject(new AsyncSemaphoreCancelledError());
        },
      };
      signal.addEventListener('abort', item.cancel, { once: true });
      this.#queue.push(item);
    });
  }

  /** 处理应用类内部的辅助逻辑。 */
  #releasePermit(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.#queue.shift();
      if (!next) {
        this.#active -= 1;
        return;
      }
      next.signal.removeEventListener('abort', next.cancel);
      next.resolve(this.#releasePermit());
    };
  }
}
