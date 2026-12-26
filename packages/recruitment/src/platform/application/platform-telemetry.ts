import type { TaskLogger } from '@jobhunter/common/tasks';
import { platformDefinitions, type PlatformProviderKey } from '../contracts/catalog.js';
import type { PlatformCommand } from '../contracts/commands.js';
import { platformFailure, type PlatformProgress } from './platform-progress.js';
import { observePlatformMetrics, type PlatformMetric } from './platform-metrics.js';

/** 每批重新累计耗时，避免总计取整后相减导致小批次丢失。 */
class BatchMetrics {
  readonly start = performance.now();
  readonly times = { pacingMs: 0, queueMs: 0, networkMs: 0, parseMs: 0, storageMs: 0 };
  readonly misses = { identity: 0, unmatched: 0, incomplete: 0, expired: 0 };
  received = 0;
  duplicates = 0;

  public add(sample: PlatformMetric): void {
    if (sample.key === 'cacheMiss') this.misses[sample.reason]++;
    else this.times[sample.key] += sample.elapsed;
  }

  public summary(): Record<string, unknown> {
    return {
      received: this.received,
      duplicates: this.duplicates,
      durationMs: Math.round(performance.now() - this.start),
      timings: Object.fromEntries(
        Object.entries(this.times).map(([key, ms]) => [key, Math.round(ms)]),
      ),
      cacheMisses: { ...this.misses },
    };
  }
}

/** 只从任务进度取数值，不能展开含职位标识、查询范围或断点的原对象。 */
function counts(progress: PlatformProgress): Record<string, number> {
  return {
    processed: progress.processed,
    saved: progress.saved,
    reused: progress.reused ?? 0,
    filtered: progress.filtered ?? 0,
    missingCompany: progress.skipped,
    paused: progress.skippedPaused ?? 0,
    parseSkipped: progress.skippedParse?.count ?? 0,
    listRequests: progress.requests?.list ?? 0,
    detailRequests: progress.requests?.detail ?? 0,
    navigations: progress.requests?.navigation ?? 0,
  };
}

/** 日志按任务独立聚合。批次以物理页号区分重放位置，任务结束另报累计值。 */
export class PlatformTelemetry {
  readonly #total = new BatchMetrics();
  #batch = new BatchMetrics();
  #before: Record<string, number> = {};
  #page = 0;
  #replay = false;
  readonly #fields;

  public constructor(
    private readonly logger: TaskLogger | undefined,
    taskId: string,
    provider: PlatformProviderKey,
    command: PlatformCommand,
    batchLimit: number,
    private readonly progress: PlatformProgress,
  ) {
    const requested = command.action === 'connect' ? command.acquisitionMode : undefined;
    const mode =
      command.action === 'connect' || command.action === 'acquire'
        ? (requested ?? platformDefinitions[provider].modes[0])
        : 'existing';
    this.#fields = { taskId, provider, action: command.action, mode, batchLimit };
  }

  /** 连接阶段触发的首页加载计入首批，批间等待计入下一批。 */
  public begin(page: number, replay: boolean): void {
    this.#page = page;
    this.#replay = replay;
  }

  /** 记录官网实际条数和两层去重结果，不使用官网总数推算。 */
  public rows(received: number, remaining: number): void {
    this.#batch.received = received;
    this.#batch.duplicates = Math.max(0, received - remaining);
    this.#total.received += received;
    this.#total.duplicates += this.#batch.duplicates;
  }

  /** 单条详情隔离时保留失败位置，不输出职位正文或搜索词。 */
  public skipped(reason: string): void {
    this.#write('warn', 'platform.detail.skipped', { ...this.#position(), reason });
  }

  /** 仅整批处理完成时递增基准，失败保留最后一个未完成批次的增量。 */
  public completed(hasMore: boolean, capacityReached: boolean): void {
    this.#write('info', 'platform.batch.completed', {
      ...this.#position(),
      metrics: this.#delta(),
      hasMore,
      capacityReached,
    });
    this.#before = counts(this.progress);
    this.#batch = new BatchMetrics();
  }

  /** 失败和取消也有唯一终态，异步清理耗时包含在任务总时长中。 */
  public async run<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
    if (!this.logger) return work();
    let outcome = 'succeeded';
    this.#write('info', 'platform.sync.started', {});
    try {
      return await observePlatformMetrics((sample) => {
        this.#batch.add(sample);
        this.#total.add(sample);
      }, work);
    } catch (error) {
      outcome = signal.aborted ? 'cancelled' : 'failed';
      const failure = platformFailure(error, signal.aborted);
      const fields = {
        ...this.#position(),
        metrics: this.#delta(),
        stage: this.progress.stage,
        category: failure.category,
        reason: failure.reason,
        httpStatus: failure.evidence?.httpStatus,
        businessCode: failure.businessCode,
      };
      if (failure.reason === 'browser_disconnected')
        this.#write('warn', 'platform.connection.lost', fields);
      if (
        failure.reason === 'verification_required' ||
        failure.reason === 'security_check' ||
        failure.reason === 'redirect_challenge'
      )
        this.#write('warn', 'platform.verification.required', fields);
      if (failure.category === 'rate_limited') this.#write('warn', 'platform.rate_limited', fields);
      const local =
        signal.aborted || this.progress.stage === 'save' || failure.category === 'internal_error';
      this.#write('warn', local ? 'platform.sync.interrupted' : 'platform.request.failed', fields);
      throw error;
    } finally {
      this.#write('info', 'platform.sync.finished', {
        metrics: { ...counts(this.progress), ...this.#total.summary() },
        ...this.#position(),
        outcome,
      });
    }
  }

  #position(): Record<string, unknown> {
    const { list = 0, detail = 0, navigation = 0 } = this.progress.requests ?? {};
    return {
      page: this.#page,
      replay: this.#replay,
      batchNumber: this.progress.batchNumber,
      requestNumber: list + detail + navigation,
      lastIntervalMs: this.progress.requests?.lastIntervalMs,
    };
  }

  #delta(): Record<string, unknown> {
    const delta = counts(this.progress);
    for (const [key, value] of Object.entries(delta)) delta[key] = value - (this.#before[key] ?? 0);
    return { ...delta, ...this.#batch.summary() };
  }

  #write(level: 'info' | 'warn', event: string, fields: Record<string, unknown>): void {
    try {
      // 线程转发和文件日志会补充宿主字段。每层最多 32 个键，指标放入独立对象。
      this.logger?.[level](event, { ...this.#fields, ...fields });
    } catch {
      // 诊断故障不应改变任务结果或掩盖原始异常。
    }
  }
}
