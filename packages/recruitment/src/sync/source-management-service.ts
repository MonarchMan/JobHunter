import { channelGroups, syncTarget } from './channel-groups.js';
import type { IdGenerator, JobSourceId, SourceChannelId } from '@jobhunter/common/domain';
import type {
  SourceChannelOverview,
  SourceManagementRepository,
  SourceOverview,
} from '../ports/source-management.js';
import type { EnqueueTaskResult, TaskRecord, TaskService } from '@jobhunter/common/tasks';
import type { JobIntakePolicy } from '../contracts/job-intake.js';
import type { SourceSyncChannel } from '../ports/source-management.js';

/** 未指定来源同步目标时抛出的参数错误。 */
export class SourceSyncTargetRequiredError extends TypeError {
  public constructor() {
    super('请先在个人资料中确认目标岗位，再同步职位。');
    this.name = 'SourceSyncTargetRequiredError';
  }
}

/** 管理来源查询、启停和同步任务投递。 */
export class SourceManagementService {
  readonly #sources: SourceManagementRepository;
  readonly #tasks: TaskService;
  readonly #ids: IdGenerator;
  readonly #jobIntakePolicy: JobIntakePolicy;
  readonly #activeChannel: () => SourceSyncChannel;

  /** 执行应用组件对外暴露的操作。 */
  public constructor(input: {
    readonly sources: SourceManagementRepository;
    readonly tasks: TaskService;
    readonly ids: IdGenerator;
    readonly jobIntakePolicy: JobIntakePolicy;
    readonly activeChannel?: () => SourceSyncChannel;
  }) {
    this.#sources = input.sources;
    this.#tasks = input.tasks;
    this.#ids = input.ids;
    this.#jobIntakePolicy = input.jobIntakePolicy;
    this.#activeChannel = input.activeChannel ?? (() => 'intern');
  }

  /** 执行应用组件对外暴露的操作。 */
  public isSyncReady(): boolean {
    return this.#jobIntakePolicy.isReady();
  }

  /** 执行应用组件对外暴露的操作。 */
  public requireSyncReady(): void {
    if (!this.isSyncReady()) throw new SourceSyncTargetRequiredError();
  }

  /** 执行应用组件对外暴露的操作。 */
  public activeChannel(): SourceSyncChannel {
    return this.#activeChannel();
  }

  /** 执行应用组件对外暴露的操作。 */
  public list(): readonly SourceOverview[] {
    return this.#sources.list();
  }

  /** 执行应用组件对外暴露的操作。 */
  public get(id: JobSourceId): SourceOverview | null {
    return this.#sources.get(id);
  }

  /** 执行应用组件对外暴露的操作。 */
  public listChannels(): readonly SourceChannelOverview[] {
    return this.#sources.listChannels();
  }

  /** 执行应用组件对外暴露的操作。 */
  public getChannel(id: SourceChannelId): SourceChannelOverview | null {
    return this.#sources.getChannel(id);
  }

  /** 投递渠道下所有启用来源的同步任务。 */
  public enqueueChannelSync(input: {
    readonly channelIds: readonly SourceChannelId[] | 'all';
    readonly idempotencyToken?: string;
  }): readonly EnqueueTaskResult[] {
    this.requireSyncReady();
    const channels =
      input.channelIds === 'all'
        ? this.#sources
            .listChannels()
            .filter(
              (channel) => channel.effectiveEnabled && channel.channel === this.activeChannel(),
            )
        : input.channelIds.map((id) => {
            const channel = this.#sources.getChannel(id);
            if (!channel) throw new TypeError(`Source channel not found: ${id}`);
            if (channel.channel !== this.activeChannel()) {
              throw new TypeError('该渠道不是当前选择的同步招聘渠道。');
            }
            if (!channel.effectiveEnabled) throw new TypeError(`Source channel is disabled: ${id}`);
            return channel;
          });
    return this.#enqueue(
      channels.flatMap((channel) => channel.sources.filter((s) => s.effectiveEnabled)),
      input.idempotencyToken,
    );
  }

  /** 投递单个来源同步任务。 */
  public enqueueSync(input: {
    readonly sourceIds: readonly JobSourceId[] | 'all';
    readonly idempotencyToken?: string;
  }): readonly EnqueueTaskResult[] {
    this.requireSyncReady();
    const selected =
      input.sourceIds === 'all'
        ? this.#sources
            .list()
            .filter((source) => source.effectiveEnabled && source.channel === this.activeChannel())
        : input.sourceIds.map((id) => {
            const source = this.#sources.get(id);
            if (!source) throw new TypeError(`Source not found: ${id}`);
            if (source.channel !== this.activeChannel()) {
              throw new TypeError('该来源不属于当前选择的同步招聘渠道。');
            }
            if (!source.effectiveEnabled) throw new TypeError(`Source is disabled: ${id}`);
            return source;
          });
    const channels = new Set(selected.map((s) => s.channelId));
    return this.#enqueue(
      this.#sources.list().filter((s) => s.effectiveEnabled && channels.has(s.channelId)),
      input.idempotencyToken,
    );
  }

  /** 每个渠道只发布一个命令，幂等键覆盖本轮冻结的所有来源。 */
  #enqueue(
    sources: readonly SourceOverview[],
    idempotencyToken?: string,
  ): readonly EnqueueTaskResult[] {
    const token = idempotencyToken?.trim() ? idempotencyToken.trim() : this.#ids.generate();
    return channelGroups([...new Map(sources.map((s) => [s.id, s])).values()]).map((group) =>
      this.#tasks.enqueue({
        taskType: 'source.sync',
        payload: { ...syncTarget(group), trigger: 'manual' },
        idempotencyKey: `source.sync:${group.map((s) => s.id).join('|')}:manual:${token}`,
      }),
    );
  }
}

/** 应用层数据结构或端口契约。 */
export interface TaskWaitDelay {
  wait(milliseconds: number, signal: AbortSignal): Promise<void>;
}

/** 执行应用层的解析、转换或编排辅助逻辑。 */
export class TaskWaitService {
  readonly #tasks: Pick<TaskService, 'get'>;
  readonly #delay: TaskWaitDelay;

  public constructor(tasks: Pick<TaskService, 'get'>, delay: TaskWaitDelay) {
    this.#tasks = tasks;
    this.#delay = delay;
  }

  /** 执行应用组件对外暴露的操作。 */
  public async wait(taskId: TaskRecord['id'], signal: AbortSignal): Promise<TaskRecord | null> {
    let interval = 250;
    for (;;) {
      signal.throwIfAborted();
      const task = this.#tasks.get(taskId);
      if (!task || ['succeeded', 'failed', 'cancelled'].includes(task.status)) return task;
      await this.#delay.wait(interval, signal);
      interval = Math.min(2_000, Math.ceil(interval * 1.5));
    }
  }
}
