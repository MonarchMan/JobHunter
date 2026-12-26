import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { hasNonRetryableAgentError } from '../../agent/errors.js';
import { withTaskExecution } from '../contracts/execution-scope.js';
import type { Clock, TaskId } from '@jobhunter/common/domain';
import type { HandlerRegistry } from '../contracts/handler-registry.js';
import type {
  TaskCancellationNotifier,
  TaskHandlerContext,
  TaskLogger,
  TaskQueue,
  TaskRecord,
} from '../contracts/model.js';
import { classifyTaskError, TaskExecutionError } from './retry-policy.js';
import type { RetryPolicy } from './retry-policy.js';
import type { ScheduleService } from './schedule-service.js';

/** 应用层数据结构或端口契约。 */
export interface WorkerDelay {
  wait(milliseconds: number, signal: AbortSignal): Promise<void>;
}

/** 中央引擎将已领取任务交给执行宿主；宿主不能自行领取或推进定时计划。 */
/** 领取前预留的执行容量，所有结束路径必须释放且只释放一次。 */
export interface TaskExecutionReservation {
  execute(task: TaskRecord, context: TaskHandlerContext): Promise<unknown>;
  release(): void;
}

export interface TaskExecutionPort {
  assertHealthy?(): void;
  metrics?(): Readonly<Record<string, unknown>>;
  deferExpansion?(milliseconds: number): void;
  reserve?(
    taskType: string,
    affinity?: string,
    affinityGroup?: string,
  ): TaskExecutionReservation | undefined;
  releaseAffinity?(key: string): void;
  execute(task: TaskRecord, context: TaskHandlerContext): Promise<unknown>;
}

/** 基于 Node 定时器的默认延时实现。 */
export const nativeWorkerDelay: WorkerDelay = {
  async wait(milliseconds, signal): Promise<void> {
    await delay(milliseconds, undefined, { signal });
  },
};

/** 应用层数据结构或端口契约。 */
export interface WorkerEngineOptions {
  readonly periodicEnabled?: boolean;
  readonly rootTaskIds?: () => readonly string[] | undefined;
  readonly workerId: string;
  readonly heartbeatIntervalMs?: number;
  readonly emptyPollMinimumMs?: number;
  readonly emptyPollMaximumMs?: number;
  readonly schedulerPollMs?: number;
  /** 独立维护轮询不参与任务调度和租约恢复。 */
  readonly periodicPollMs?: number;
  readonly shutdownGraceMs?: number;
  readonly services?: Readonly<Record<string, unknown>>;
  readonly taskTypeConcurrency?: Readonly<Record<string, number>>;
  /** 逻辑队列总额度，成员类型的配置不能突破此上限。 */
  readonly taskQueueConcurrency?: Readonly<Record<string, number>>;
}

/** 运行任务必须携带领取时生成的分派身份，缺失时拒绝提交。 */
function executionOwner(task: TaskRecord): string {
  if (!task.leaseOwner) throw new TypeError('Task dispatch has no owner');
  return task.leaseOwner;
}

const silentLogger: TaskLogger = {
  info(event, fields): void {
    void event;
    void fields;
  },
  warn(event, fields): void {
    void event;
    void fields;
  },
  error(event, fields): void {
    void event;
    void fields;
  },
};

/** 应用层使用的类型约束。 */
type AbortReason = 'shutdown' | 'lease_lost' | 'cancelled';

/** 领取任务、维护租约、执行处理器、重试并优雅退出的 Worker 引擎。 */
export class WorkerEngine implements TaskCancellationNotifier {
  readonly #queue: TaskQueue;
  readonly #registry: HandlerRegistry;
  readonly #clock: Clock;
  readonly #retryPolicy: RetryPolicy;
  readonly #scheduleService: ScheduleService;
  readonly #logger: TaskLogger;
  readonly #delay: WorkerDelay;
  readonly #onBusyChange: ((busy: boolean) => void) | undefined;
  readonly #periodicWork: ((signal: AbortSignal) => Promise<void>) | undefined;
  readonly #isQueueBusy: (error: unknown) => boolean;
  readonly #executor: TaskExecutionPort | undefined;
  readonly #lifecycle = new AbortController();
  #periodicLoop: Promise<void> | undefined;
  readonly #options: Required<WorkerEngineOptions>;
  readonly #controllers = new Map<TaskId, AbortController>();
  readonly #inFlight = new Set<Promise<void>>();
  readonly #activeQueues = new Map<string, number>();
  readonly #activeTypes = new Map<string, number>();
  readonly #lastClaimedType = new Map<string, string>();
  #stopping = false;

  /** 执行应用组件对外暴露的操作。 */
  public constructor(input: {
    readonly queue: TaskQueue;
    readonly registry: HandlerRegistry;
    readonly clock: Clock;
    readonly retryPolicy: RetryPolicy;
    readonly scheduleService: ScheduleService;
    readonly logger?: TaskLogger;
    readonly workerDelay?: WorkerDelay;
    readonly onBusyChange?: (busy: boolean) => void;
    readonly periodicWork?: (signal: AbortSignal) => Promise<void>;
    readonly isQueueBusy?: (error: unknown) => boolean;
    readonly executor?: TaskExecutionPort;
    readonly options: WorkerEngineOptions;
  }) {
    this.#queue = input.queue;
    this.#registry = input.registry;
    this.#clock = input.clock;
    this.#retryPolicy = input.retryPolicy;
    this.#scheduleService = input.scheduleService;
    this.#logger = input.logger ?? silentLogger;
    this.#delay = input.workerDelay ?? nativeWorkerDelay;
    this.#onBusyChange = input.onBusyChange;
    this.#periodicWork = input.periodicWork;
    this.#isQueueBusy = (error) =>
      !hasNonRetryableAgentError(error) && (input.isQueueBusy?.(error) ?? false);
    this.#executor = input.executor;
    this.#options = {
      periodicEnabled: input.options.periodicEnabled ?? true,
      rootTaskIds: input.options.rootTaskIds ?? (() => undefined),
      workerId: input.options.workerId,
      heartbeatIntervalMs: input.options.heartbeatIntervalMs ?? 30_000,
      emptyPollMinimumMs: input.options.emptyPollMinimumMs ?? 1_000,
      emptyPollMaximumMs: input.options.emptyPollMaximumMs ?? 10_000,
      schedulerPollMs: input.options.schedulerPollMs ?? 1_000,
      periodicPollMs: input.options.periodicPollMs ?? input.options.schedulerPollMs ?? 1_000,
      shutdownGraceMs: input.options.shutdownGraceMs ?? 10_000,
      services: input.options.services ?? {},
      taskTypeConcurrency: input.options.taskTypeConcurrency ?? {},
      taskQueueConcurrency: input.options.taskQueueConcurrency ?? {},
    };
    if (!this.#options.workerId.trim()) throw new TypeError('Worker ID must not be empty.');
    for (const [taskType, concurrency] of Object.entries(this.#options.taskTypeConcurrency)) {
      if (!taskType.trim()) throw new TypeError('Task type concurrency key must not be empty.');
      if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 32) {
        throw new TypeError(`Invalid task type concurrency for ${taskType}.`);
      }
    }
    for (const [key, concurrency] of Object.entries(this.#options.taskQueueConcurrency)) {
      if (!key.trim() || key !== key.trim()) throw new TypeError('Invalid task queue key.');
      if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 32)
        throw new TypeError(`Invalid task queue concurrency for ${key}.`);
    }
  }

  /** 所属队列由 Handler 声明，通用引擎不识别业务类型。 */
  #queueKey(taskType: string): string {
    return this.#registry.has(taskType)
      ? (this.#registry.get(taskType).queueKey ?? taskType)
      : taskType;
  }

  /** 按注册顺序枚举队列；多个成员不再增加组间轮转权重。 */
  #queueKeys(): readonly string[] {
    return [...new Set(this.#registry.taskTypes().map((type) => this.#queueKey(type)))];
  }

  /** 独立队列继承类型额度，显式配置优先于处理器声明的共享额度。 */
  #queueLimit(key: string): number {
    return (
      this.#options.taskQueueConcurrency[key] ??
      (this.#registry.has(key) && this.#queueKey(key) === key
        ? (this.#options.taskTypeConcurrency[key] ?? 1)
        : this.#registry.defaultQueueConcurrency(key))
    );
  }

  /** 从上次成功分派类型的下一项轮转，空类型与不可分派的会话不会挡住兄弟项。 */
  #orderedTypes(key: string): readonly string[] {
    const types = this.#registry.taskTypes().filter((type) => this.#queueKey(type) === key);
    const start = types.indexOf(this.#lastClaimedType.get(key) ?? '') + 1;
    return [...types.slice(start), ...types.slice(0, start)];
  }

  /** 尝试领取并执行一个任务；返回是否实际领取到任务。 */
  public async runOnce(taskType?: string): Promise<boolean> {
    return this.#runTypesOnce(
      taskType ? [taskType] : this.#queueKeys().flatMap((key) => this.#orderedTypes(key)),
    );
  }

  /** 所有领取入口复用组与类型额度；在首个 await 前完成检查和占位。 */
  async #runTypesOnce(types: readonly string[]): Promise<boolean> {
    if (this.#stopping) return false;
    // 1、组与类型同时有名额才预留线程并领取，未领取不消耗额度。
    for (const queueType of types) {
      const key = this.#queueKey(queueType);
      if (
        (this.#activeQueues.get(key) ?? 0) >= this.#queueLimit(key) ||
        (this.#activeTypes.get(queueType) ?? 0) >=
          (this.#options.taskTypeConcurrency[queueType] ?? 1)
      )
        continue;
      const handler = this.#registry.has(queueType) ? this.#registry.get(queueType) : undefined;
      const reservation = this.#executor?.reserve?.(
        queueType,
        handler?.executionAffinity,
        handler?.executionAffinityGroup,
      );
      if (this.#executor?.reserve && !reservation) continue;
      const roots = this.#options.rootTaskIds();
      let task: TaskRecord | null;
      try {
        task = this.#queue.claim({
          ...(roots ? { rootTaskIds: roots } : {}),
          taskType: queueType,
          workerId: `${this.#options.workerId}:${randomUUID()}`,
          now: this.#clock.now(),
          leaseDurationMsFor: (claimedType) =>
            this.#registry.has(claimedType)
              ? this.#registry.get(claimedType).leaseDurationMs
              : 120_000,
        });
      } catch (error) {
        reservation?.release();
        throw error;
      }
      if (!task) {
        reservation?.release();
        continue;
      }
      this.#activeQueues.set(key, (this.#activeQueues.get(key) ?? 0) + 1);
      this.#activeTypes.set(queueType, (this.#activeTypes.get(queueType) ?? 0) + 1);
      this.#lastClaimedType.set(key, queueType);
      const execution = this.#execute(task, reservation);
      this.#inFlight.add(execution);
      try {
        if (this.#inFlight.size === 1) this.#onBusyChange?.(true);
        await execution;
      } finally {
        this.#inFlight.delete(execution);
        // 2、成功、失败、取消与提交异常都释放名额，避免后续任务永久等待。
        this.#activeQueues.set(key, (this.#activeQueues.get(key) ?? 1) - 1);
        this.#activeTypes.set(queueType, (this.#activeTypes.get(queueType) ?? 1) - 1);
        reservation?.release();
        if (this.#inFlight.size === 0) this.#onBusyChange?.(false);
      }
      return true;
    }
    return false;
  }

  /** 执行单个任务并协调心跳、取消、成功提交和失败重试。 */
  async #execute(task: TaskRecord, reservation?: TaskExecutionReservation): Promise<void> {
    const handler = this.#registry.has(task.taskType) ? this.#registry.get(task.taskType) : null;
    const controller = new AbortController();
    this.#controllers.set(task.id, controller);
    let heartbeatStopped = false;
    const heartbeat = this.#heartbeat(task, controller, handler?.leaseDurationMs ?? 120_000, () => {
      return heartbeatStopped;
    });
    const startedAt = this.#clock.now();
    this.#logger.info('task.started', {
      taskId: task.id,
      taskType: task.taskType,
      queueKey: this.#queueKey(task.taskType),
      attempt: task.attemptCount,
      leaseOwner: executionOwner(task),
    });

    // 1、执行阶段的锁冲突不代表队列不可写；只在开始提交结果后切换阶段。
    let committing = false;
    try {
      if (!handler) {
        throw new TaskExecutionError('invalid_config', 'No handler is registered for task type.');
      }
      const output = await withTaskExecution(
        {
          taskId: task.id,
          taskType: task.taskType,
          parentTaskId: task.parentTaskId,
          logger: this.#logger,
          owner: executionOwner(task),
          attempt: task.attemptCount,
          now: () => this.#clock.now(),
        },
        () => {
          const context: TaskHandlerContext = {
            taskId: task.id,
            attempt: task.attemptCount,
            checkpoint: (result: unknown): void => {
              if (
                !this.#queue.checkpoint(
                  task.id,
                  executionOwner(task),
                  task.attemptCount,
                  this.#clock.now(),
                  result,
                )
              ) {
                controller.abort('lease_lost' satisfies AbortReason);
                throw new TaskExecutionError(
                  'cancelled',
                  'Task no longer owns its execution lease.',
                );
              }
            },
            signal: controller.signal,
            clock: this.#clock,
            logger: this.#logger,
            services: this.#options.services,
          };
          if (this.#executor)
            return (reservation ?? this.#executor)
              .execute(task, context)
              .then((output) => handler.outputSchema.parse(output));
          return this.#registry.execute(
            task.taskType,
            context,
            handler.retryPayload?.(task.payload, task.result) ?? task.payload,
          );
        },
      );
      if (handler.executionAffinity && handler.releasesExecutionAffinity?.(output))
        this.#executor?.releaseAffinity?.(handler.executionAffinity);
      const lateCancellationPolicy =
        typeof handler.lateCancellationPolicy === 'function'
          ? handler.lateCancellationPolicy(output)
          : handler.lateCancellationPolicy;
      const completionWinsLateCancellation = lateCancellationPolicy === 'complete';
      committing = true;
      await this.#commitWithRetry(() => {
        if (controller.signal.reason === 'cancelled' && !completionWinsLateCancellation) {
          this.#queue.markCancelled(task.id, executionOwner(task), this.#clock.now());
        } else if (
          !controller.signal.aborted ||
          (controller.signal.reason === 'cancelled' && completionWinsLateCancellation)
        ) {
          const completed = this.#queue.complete(
            task.id,
            executionOwner(task),
            this.#clock.now(),
            output,
            { allowRequestedCancellation: completionWinsLateCancellation },
          );
          if (completed) {
            this.#logger.info('task.finished', {
              taskId: task.id,
              taskType: task.taskType,
              attempt: task.attemptCount,
              durationMs: this.#clock.now() - startedAt,
              result: 'succeeded',
            });
          } else {
            this.#finalizeRequestedCancellation(task);
          }
        }
      });
    } catch (error) {
      // 2、失败路径统一交给分类、退避和最终失败处理。
      try {
        if (committing && this.#isQueueBusy(error)) {
          // 2.a、数据库提交不可用时停止续租，由既有租约恢复处理，不能误报业务失败。
          controller.abort('lease_lost' satisfies AbortReason);
          this.#logger.warn('worker.queue_busy', { phase: 'completion', taskId: task.id });
        } else {
          await this.#commitWithRetry(() => {
            this.#handleFailure(task, controller, error);
          });
        }
      } catch (failureError) {
        if (!this.#isQueueBusy(failureError)) throw failureError;
        this.#logger.warn('worker.queue_busy', { phase: 'failure_commit', taskId: task.id });
      }
    } finally {
      heartbeatStopped = true;
      controller.abort('finished');
      await heartbeat;
      if (this.#controllers.get(task.id) === controller) this.#controllers.delete(task.id);
    }
  }

  /** 短暂写锁冲突只重提队列状态。每次提交重新判断取消和执行权，耗尽预算后交给租约恢复。 */
  async #commitWithRetry(commit: () => void): Promise<void> {
    const deadline = performance.now() + 500;
    for (let attempt = 0; ; attempt++) {
      try {
        commit();
        return;
      } catch (error) {
        // 调度连接的锁等待很短。已在业务连接上长时间等待的写入不能再叠加多轮超时。
        const backoff = 25 * 2 ** attempt;
        if (!this.#isQueueBusy(error) || attempt >= 2 || performance.now() + backoff > deadline)
          throw error;
        const signal = this.#lifecycle.signal;
        if (signal.aborted) throw error;
        try {
          await this.#delay.wait(backoff, signal);
        } catch {
          throw error;
        }
      }
    }
  }

  /** 定期续租，并在租约丢失或收到取消请求时中止处理器。 */
  async #heartbeat(
    task: TaskRecord,
    controller: AbortController,
    leaseDurationMs: number,
    stopped: () => boolean,
  ): Promise<void> {
    while (!stopped() && !controller.signal.aborted) {
      try {
        await this.#delay.wait(this.#options.heartbeatIntervalMs, controller.signal);
      } catch {
        return;
      }
      if (stopped()) return;
      try {
        const result = this.#queue.heartbeat({
          taskId: task.id,
          workerId: executionOwner(task),
          now: this.#clock.now(),
          leaseDurationMs,
        });
        if (!result.ownsLease) controller.abort('lease_lost' satisfies AbortReason);
        else if (result.cancelRequested) controller.abort('cancelled' satisfies AbortReason);
      } catch (error) {
        if (this.#isQueueBusy(error)) {
          // 1、锁忙不代表已续租，下轮仍通过仓储检查实际租约所有权。
          this.#logger.warn('worker.queue_busy', { phase: 'heartbeat', taskId: task.id });
        } else {
          // 2、无法确认租约仍有效时必须停止处理，防止失去所有权后继续提交结果。
          controller.abort('lease_lost' satisfies AbortReason);
          this.#logger.error('worker.heartbeat_failed', {
            taskId: task.id,
            taskType: task.taskType,
            error,
          });
          return;
        }
      }
    }
  }

  /** 按关闭、租约丢失、取消、可重试和永久失败顺序收敛任务状态。 */
  #handleFailure(task: TaskRecord, controller: AbortController, error: unknown): void {
    // 1、关闭或租约丢失时停止本地处理，不再写入不属于自己的结果。
    const reason = controller.signal.reason as AbortReason | undefined;
    if (reason === 'shutdown' || reason === 'lease_lost') return;
    if (reason === 'cancelled') {
      this.#queue.markCancelled(task.id, executionOwner(task), this.#clock.now());
      this.#logger.info('task.finished', {
        taskId: task.id,
        taskType: task.taskType,
        attempt: task.attemptCount,
        result: 'cancelled',
      });
      return;
    }

    // 2、优先完成已请求取消的任务状态，再决定是否重试。
    if (this.#finalizeRequestedCancellation(task)) return;

    const failure = classifyTaskError(error);
    // 2.a、扫描可能把底层锁冲突包装成永久失败，按暂态 I/O 处理并保留业务检查点。
    const classified = this.#isQueueBusy(error)
      ? new TaskExecutionError('io_temporary', '数据库暂时不可写，请稍后重试。', {
          cause: error,
          result: failure.result,
        })
      : failure;
    const decision = this.#retryPolicy.decide({
      category: classified.category,
      attemptCount: this.#queue.attemptsInCurrentRound(task.id),
      maxAttempts: this.#registry.has(task.taskType)
        ? this.#registry.get(task.taskType).defaultMaxAttempts
        : 1,
      now: this.#clock.now(),
      retryAfterAt: classified.retryAfterAt,
      retryable: classified.retryable,
    });
    // 3、可重试错误进入退避队列，否则写入最终失败状态。
    if (decision.retry && decision.availableAt !== null) {
      const occurredAt = this.#clock.now();
      const rescheduled = this.#queue.reschedule({
        taskId: task.id,
        workerId: executionOwner(task),
        availableAt: decision.availableAt,
        occurredAt,
        result: classified.result,
        retryPayload: this.#registry.get(task.taskType).retryPayload,
      });
      if (!rescheduled) {
        if (this.#finalizeRequestedCancellation(task)) return;
        // 重试准入被拒绝时队列已原子保留检查点，原始执行失败仍需写入日志。
        const current = this.#queue.get(task.id);
        if (current?.status === 'failed' && current.attemptCount === task.attemptCount)
          this.#logger.error('task.failed', {
            taskId: task.id,
            taskType: task.taskType,
            attempt: task.attemptCount,
            errorCategory: current.errorCategory ?? classified.category,
            error: classified,
          });
        return;
      }
      this.#logger.warn('task.retry_scheduled', {
        taskId: task.id,
        taskType: task.taskType,
        attempt: task.attemptCount,
        errorCategory: classified.category,
        startedAt: task.startedAt,
        finishedAt: occurredAt,
        retryAt: decision.availableAt,
        error: classified,
      });
      return;
    }

    const category = classified.category;
    this.#queue.fail({
      taskId: task.id,
      workerId: executionOwner(task),
      finishedAt: this.#clock.now(),
      category,
      summary: classified.safeSummary,
      result: classified.result,
    });
    this.#logger.error('task.failed', {
      taskId: task.id,
      taskType: task.taskType,
      attempt: task.attemptCount,
      errorCategory: category,
      error: classified,
    });
  }

  /** 将仍持有租约且已请求取消的任务安全标记为 cancelled。 */
  #finalizeRequestedCancellation(task: TaskRecord): boolean {
    const current = this.#queue.get(task.id);
    if (current?.status !== 'running' || current.cancelRequestedAt === null) return false;
    const cancelled = this.#queue.markCancelled(task.id, executionOwner(task), this.#clock.now());
    if (cancelled) {
      this.#logger.info('task.finished', {
        taskId: task.id,
        taskType: task.taskType,
        attempt: task.attemptCount,
        result: 'cancelled',
      });
    }
    return true;
  }

  /** 启动调度循环和按逻辑队列拆分的领取循环，直到 Worker 停止。 */
  public async run(signal?: AbortSignal): Promise<void> {
    // 1、监听外部退出信号；2. 并行运行调度器和任务领取器。
    const shutdown = (): void => {
      void this.shutdown();
    };
    signal?.addEventListener('abort', shutdown, { once: true });
    if (signal?.aborted) await this.shutdown();
    this.#periodicLoop =
      this.#periodicWork && this.#options.periodicEnabled ? this.#runPeriodicLoop() : undefined;
    const loops = [
      ...(this.#periodicLoop ? [this.#periodicLoop] : []),
      this.#runSchedulerLoop(),
      ...(this.#executor?.reserve
        ? [this.#runPooledClaimLoop()]
        : this.#queueKeys().flatMap((key) =>
            Array.from({ length: this.#queueLimit(key) }, () => this.#runClaimLoop(key)),
          )),
    ];
    try {
      await Promise.all(loops);
    } finally {
      signal?.removeEventListener('abort', shutdown);
      // 3、异常退出也先取消各循环，等待子进程退出后才能关闭数据库连接。
      await this.shutdown();
      await Promise.allSettled(loops);
    }
  }

  /** 池模式轮转逻辑队列，组内类型也轮转，成员较多的组不额外占用轮转次数。 */
  async #runPooledClaimLoop(): Promise<void> {
    const queues = this.#queueKeys();
    let cursor = 0;
    let failure: Error | undefined;
    let emptyDelay = this.#options.emptyPollMinimumMs;
    while (!this.#stopping) {
      if (failure) throw failure;
      this.#executor?.assertHealthy?.();
      // 1、只为本轮有到期任务的类型预留容量，减少空轮询的写锁和无效扩容。
      let ready: ReadonlySet<string> | undefined;
      try {
        ready = this.#queue.readyTaskTypes?.(
          this.#registry.taskTypes(),
          this.#clock.now(),
          this.#options.rootTaskIds(),
        );
      } catch (error) {
        if (!this.#isQueueBusy(error)) throw error;
        this.#executor?.deferExpansion?.(5_000);
        ready = new Set();
      }
      // 2、按原队列顺序分派，空组也占轮转位置，实际领取时重新校验工作流范围。
      let claimedAny = false;
      for (let index = 0; index < queues.length; index++) {
        if (ready?.size === 0) break;
        const key = queues[(cursor + index) % queues.length];
        if (!key) continue;
        const types = this.#orderedTypes(key);
        const candidates = ready ? types.filter((type) => ready.has(type)) : types;
        if (!candidates.length) continue;
        const previous = this.#inFlight.size;
        const execution = this.#runTypesOnce(candidates);
        const claimed = this.#inFlight.size > previous;
        claimedAny ||= claimed;
        void execution.catch((error: unknown) => {
          if (this.#isQueueBusy(error)) this.#executor?.deferExpansion?.(5_000);
          if (!this.#isQueueBusy(error))
            failure = error instanceof Error ? error : new Error('Task scheduling failed');
        });
      }
      cursor = queues.length ? (cursor + 1) % queues.length : 0;
      try {
        await this.#delay.wait(
          this.#inFlight.size ? Math.min(this.#options.emptyPollMinimumMs, 100) : emptyDelay,
          this.#lifecycle.signal,
        );
        emptyDelay = claimedAny
          ? this.#options.emptyPollMinimumMs
          : Math.min(this.#options.emptyPollMaximumMs, emptyDelay * 2);
      } catch {
        return;
      }
    }
  }

  /** 内联执行按组轮询；组内仍由统一领取路径分配名额与轮转类型。 */
  async #runClaimLoop(queueKey: string): Promise<void> {
    let emptyDelay = this.#options.emptyPollMinimumMs;
    while (!this.#stopping) {
      let claimed = false;
      try {
        claimed = await this.#runTypesOnce(this.#orderedTypes(queueKey));
      } catch (error) {
        if (!this.#isQueueBusy(error)) throw error;
        this.#logger.warn('worker.queue_busy', { phase: 'claim', queueKey });
      }
      if (claimed) {
        emptyDelay = this.#options.emptyPollMinimumMs;
        continue;
      }
      try {
        await this.#delay.wait(emptyDelay, this.#lifecycle.signal);
      } catch {
        // A timer cancellation is only a wake-up signal for the next state check.
      }
      emptyDelay = Math.min(this.#options.emptyPollMaximumMs, emptyDelay * 2);
    }
  }

  /** 独立驱动周期工作，维护子进程等待不阻塞普通调度。 */
  async #runPeriodicLoop(): Promise<void> {
    while (!this.#stopping) {
      // 1、周期维护自行判断持久化到期时间；异常只记录，不终止任务调度。
      try {
        await this.#periodicWork?.(this.#lifecycle.signal);
      } catch (error) {
        if (!this.#lifecycle.signal.aborted) {
          this.#logger.error('worker.periodic_work_failed', {
            result: 'failed',
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      try {
        await this.#delay.wait(this.#options.periodicPollMs, this.#lifecycle.signal);
      } catch {
        return;
      }
    }
  }

  /** 周期扫描到期调度；锁冲突延后本轮，不改变调度游标。 */
  async #runSchedulerLoop(): Promise<void> {
    while (!this.#stopping) {
      try {
        // 1、独立扫描过期租约，避免某个任务类型的领取循环被长任务占住后无法恢复任务。
        const recovery = this.#queue.recoverExpired(this.#clock.now());
        if (recovery.recovered > 0 || recovery.exhausted > 0) {
          this.#logger.warn('worker.expired_leases_recovered', recovery);
        }
        // 2、同一调度循环推进到期计划，减少重复轮询数据库。
        if (this.#options.periodicEnabled) this.#scheduleService.enqueueDue();
      } catch (error) {
        if (!this.#isQueueBusy(error)) throw error;
        this.#logger.warn('worker.queue_busy', { phase: 'recovery_or_schedule' });
      }
      try {
        await this.#delay.wait(this.#options.schedulerPollMs, this.#lifecycle.signal);
      } catch {
        // A timer cancellation is only a wake-up signal for the next state check.
      }
    }
  }

  /** 停止领取、取消活动任务，并在宽限期内等待在途执行结束。 */
  public async shutdown(): Promise<void> {
    if (this.#stopping) return;
    this.#stopping = true;
    this.#lifecycle.abort('shutdown');
    for (const controller of this.#controllers.values()) {
      controller.abort('shutdown' satisfies AbortReason);
    }
    if (this.#inFlight.size === 0 && !this.#periodicLoop) return;
    const grace = new AbortController();
    try {
      await Promise.race([
        Promise.allSettled([
          ...this.#inFlight,
          ...(this.#periodicLoop ? [this.#periodicLoop] : []),
        ]),
        delay(this.#options.shutdownGraceMs, undefined, { signal: grace.signal }),
      ]);
    } finally {
      // 1、提前收敛时清除宽限定时器，避免没有剩余工作却仍阻止进程退出。
      grace.abort();
    }
  }

  /** 接收应用层取消通知并中止对应任务的本地执行。 */
  public notifyCancellation(taskId: TaskId): void {
    this.#controllers.get(taskId)?.abort('cancelled' satisfies AbortReason);
  }
}
