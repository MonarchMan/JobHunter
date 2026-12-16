/** 通用限流错误由业务适配器转换，不依赖业务模块。 */
class SourceError extends Error {
  constructor(_category: string, message: string) {
    super(message);
  }
}
interface SourceRateLimitGate {
  beforeRequest(input: { sourceKey: string; signal: AbortSignal }): Promise<void>;
}

/** 来源适配器使用的数据结构或契约。 */
export interface SourceRateLimitPolicy {
  readonly requestsPerMinute: number;
  readonly burst: number;
}

interface Waiter {
  readonly signal: AbortSignal;
  readonly reserve: (() => Promise<() => void>) | undefined;
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
  readonly cancel: () => void;
}

/** 来源适配器使用的数据结构或契约。 */
interface BucketState {
  tokens: number;
  updatedAt: number;
  reserving: boolean;
  readonly queue: Waiter[];
  timer: ReturnType<typeof setTimeout> | null;
}

/** 带 FIFO 排队和取消支持的来源令牌桶限流器。 */
export class TokenBucketSourceRateLimitGate implements SourceRateLimitGate {
  readonly #policies: ReadonlyMap<string, SourceRateLimitPolicy>;
  readonly #states = new Map<string, BucketState>();
  readonly #now: () => number;

  public constructor(
    policies: ReadonlyMap<string, SourceRateLimitPolicy>,
    options: { readonly now?: () => number } = {},
  ) {
    for (const [sourceKey, policy] of policies) {
      if (!sourceKey.trim()) throw new TypeError('Rate-limit source key must not be empty.');
      if (!Number.isFinite(policy.requestsPerMinute) || policy.requestsPerMinute <= 0) {
        throw new TypeError(`Invalid requests-per-minute for source ${sourceKey}.`);
      }
      if (!Number.isSafeInteger(policy.burst) || policy.burst < 1) {
        throw new TypeError(`Invalid rate-limit burst for source ${sourceKey}.`);
      }
    }
    this.#policies = policies;
    this.#now = options.now ?? Date.now;
  }

  /** 在来源请求前消耗令牌，必要时排队等待。 */
  public beforeRequest(input: {
    readonly sourceKey: string;
    readonly signal: AbortSignal;
    /** 仅队首令牌可用后申请网络名额，返回归还名额的函数。 */
    readonly reserve?: () => Promise<() => void>;
  }): Promise<void> {
    const policy = this.#policies.get(input.sourceKey);
    if (!policy) return input.reserve?.().then(() => undefined) ?? Promise.resolve();
    if (input.signal.aborted) {
      return Promise.reject(
        new SourceError('temporary', 'Source request was cancelled while rate limited.'),
      );
    }

    const state = this.#state(input.sourceKey, policy);
    this.#refill(state, policy);
    if (!input.reserve && !state.reserving && state.queue.length === 0 && state.tokens >= 1) {
      state.tokens -= 1;
      return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        signal: input.signal,
        reserve: input.reserve,
        resolve,
        reject,
        cancel: () => {
          const index = state.queue.indexOf(waiter);
          if (index < 0) return;
          state.queue.splice(index, 1);
          input.signal.removeEventListener('abort', waiter.cancel);
          reject(new SourceError('temporary', 'Source request was cancelled while rate limited.'));
          this.#schedule(input.sourceKey, state, policy);
        },
      };
      input.signal.addEventListener('abort', waiter.cancel, { once: true });
      state.queue.push(waiter);
      this.#schedule(input.sourceKey, state, policy);
    });
  }

  /** 返回指定来源或全部来源的排队数量。 */
  public queuedCount(sourceKey?: string): number {
    if (sourceKey) return this.#states.get(sourceKey)?.queue.length ?? 0;
    return [...this.#states.values()].reduce((total, state) => total + state.queue.length, 0);
  }

  #state(sourceKey: string, policy: SourceRateLimitPolicy): BucketState {
    const existing = this.#states.get(sourceKey);
    if (existing) return existing;
    const created: BucketState = {
      tokens: policy.burst,
      updatedAt: this.#now(),
      reserving: false,
      queue: [],
      timer: null,
    };
    this.#states.set(sourceKey, created);
    return created;
  }

  /** 处理来源类内部的辅助逻辑。 */
  #refill(state: BucketState, policy: SourceRateLimitPolicy): void {
    const now = this.#now();
    const elapsedMs = Math.max(0, now - state.updatedAt);
    state.tokens = Math.min(
      policy.burst,
      state.tokens + (elapsedMs * policy.requestsPerMinute) / 60_000,
    );
    state.updatedAt = now;
  }

  /** 同一来源只有一个请求申请网络名额，已持有名额的翻页请求不能被它阻塞。 */
  #schedule(sourceKey: string, state: BucketState, policy: SourceRateLimitPolicy): void {
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    this.#refill(state, policy);
    while (state.tokens >= 1) {
      const index = state.reserving ? state.queue.findIndex((item) => !item.reserve) : 0;
      if (index < 0) return;
      const [waiter] = state.queue.splice(index, 1);
      if (!waiter) return;
      waiter.signal.removeEventListener('abort', waiter.cancel);
      if (waiter.reserve) {
        state.reserving = true;
        // 全局队列可能阻塞多个间隔，必须在真正获准发送时扣减令牌。
        void waiter
          .reserve()
          .then((release) => {
            if (waiter.signal.aborted) {
              release();
              waiter.reject(
                new SourceError('temporary', 'Source request was cancelled while rate limited.'),
              );
              return;
            }
            this.#refill(state, policy);
            // 会话翻页可能已用掉该令牌。归还名额，保留原队首顺序等待下一个令牌。
            if (state.tokens < 1) {
              release();
              state.queue.unshift(waiter);
              waiter.signal.addEventListener('abort', waiter.cancel, { once: true });
              return;
            }
            state.tokens -= 1;
            waiter.resolve();
          }, waiter.reject)
          .finally(() => {
            state.reserving = false;
            this.#schedule(sourceKey, state, policy);
          });
        continue;
      }
      state.tokens -= 1;
      waiter.resolve();
    }
    if (state.queue.length === 0) return;
    const delayMs = Math.max(
      1,
      Math.ceil(((1 - state.tokens) * 60_000) / policy.requestsPerMinute),
    );
    state.timer = setTimeout(() => {
      state.timer = null;
      this.#schedule(sourceKey, state, policy);
    }, delayMs);
    state.timer.unref();
  }
}
