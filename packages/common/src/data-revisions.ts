/** 通知只传固定范围和计数，不带任务、职位或用户正文。 */
export const revisionScopes = [
  'jobs',
  'matching',
  'tasks',
  'agents',
  'usage',
  'profiles',
  'sources',
  'settings',
  'extensions',
  'applications',
] as const;

export type RevisionScope = (typeof revisionScopes)[number];
export interface RevisionSnapshot {
  readonly instanceId: string;
  readonly serial: number;
  readonly changedAt: Readonly<Partial<Record<RevisionScope, number>>>;
  readonly revisions: Readonly<Record<RevisionScope, number>>;
}

/** 在消息端口和命令桥入口丢弃未知键，限制宿主内存中的分区数。 */
export function parseScopes(value: unknown): RevisionScope[] {
  if (
    !Array.isArray(value) ||
    value.length > revisionScopes.length ||
    !value.every((key) => revisionScopes.includes(key as RevisionScope))
  ) {
    throw new TypeError('Invalid revision scopes');
  }
  return [...new Set(value as RevisionScope[])];
}

/** 每个宿主独享一份计数。游标不匹配时直接返回完整快照，订阅之间不维护事件历史。 */
export class RevisionRegistry {
  readonly #instanceId = crypto.randomUUID();
  readonly #waiting = new Set<() => void>();
  readonly #revisions = Object.fromEntries(revisionScopes.map((key) => [key, 0])) as Record<
    RevisionScope,
    number
  >;
  readonly #changedAt: Partial<Record<RevisionScope, number>> = {};
  #serial = 0;

  snapshot(): RevisionSnapshot {
    return {
      instanceId: this.#instanceId,
      serial: this.#serial,
      changedAt: { ...this.#changedAt },
      revisions: { ...this.#revisions },
    };
  }

  invalidate(scopes: readonly RevisionScope[]): void {
    if (!scopes.length) return;
    const now = Date.now();
    for (const key of new Set(scopes)) {
      this.#revisions[key] += 1;
      this.#changedAt[key] = now;
    }
    this.#serial++;
    for (const notify of this.#waiting) notify();
  }

  /** 取消、连接关闭和保活超时都要移除等待者，避免上次订阅占用资源。 */
  async wait(cursor: unknown, signal: AbortSignal): Promise<RevisionSnapshot> {
    signal.throwIfAborted();
    if (cursor === this.#instanceId + '.' + String(this.#serial)) {
      await new Promise<void>((resolve) => {
        const done = (): void => {
          this.#waiting.delete(done);
          signal.removeEventListener('abort', done);
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(done, 20_000);
        timer.unref();
        signal.addEventListener('abort', done, { once: true });
        this.#waiting.add(done);
      });
    }
    signal.throwIfAborted();
    return this.snapshot();
  }
}
