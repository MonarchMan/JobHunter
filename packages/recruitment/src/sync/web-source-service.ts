import { parseId, type JobSourceId, type SourceChannelId } from '@jobhunter/common/domain';
import {
  webSourceChannelMutationSchema,
  webSourceChannelSchema,
  webSourceMutationSchema,
  webSourceSchema,
  webSourceSettingsMutationSchema,
  type WebSourceSettings,
  type WebSourceSettingsMutation,
  type WebSource,
  type WebSourceChannel,
  type WebSourceChannelMutation,
  type WebSourceJobCounts,
  type WebSourceMutation,
} from '@jobhunter/recruitment/contracts/web';
import { webTaskAcceptedSchema, type WebTaskAccepted } from '@jobhunter/common/web-contracts';
import { channelSchedule, globalSourceSchedule } from '../settings/source-schedule.js';
import type { SystemSettingsService } from '../settings/system-settings-service.js';
import { officialPageSizeOptions } from '../sources/catalog/official-page-size.js';
import type { TaskService } from '@jobhunter/common/tasks';
import type { SourceManagementService } from '@jobhunter/recruitment/source-management-service';
import type { SourceScheduleReconciliationService } from './source-schedule-reconciliation-service.js';

/** 应用层数据结构或端口契约。 */
export interface WebSourceRepository {
  /** 官网公司选项包含停用来源，不读取同步和健康状态。 */
  companyNames(): readonly string[];
  /** 仅打开来源详情时读取职位存量，不可见或不存在的来源返回 null。 */
  jobCounts(id: JobSourceId): WebSourceJobCounts | null;
  list(): readonly WebSource[];
  get(id: JobSourceId): WebSource | null;
  setEnabled(id: JobSourceId, enabled: boolean): void;
  listChannels(): readonly WebSourceChannel[];
  companyChannels(companyId: string): readonly WebSourceChannel[];
  /** 只计数可见公司，不装配运行和调度。 */
  countVisibleCompanies(keyword?: string, industryChannelIds?: readonly string[]): number;
  /** 先分页公司，再返回该页公司的全部可见渠道。 */
  listCompanyChannels(
    offset: number,
    limit: number,
    keyword?: string,
    industryChannelIds?: readonly string[],
  ): readonly WebSourceChannel[];
  /** 筛选范围内具备可执行物理来源的可见渠道，不受分页限制。 */
  listSyncableChannelIds(
    keyword?: string,
    industryChannelIds?: readonly string[],
  ): readonly string[];
  getChannel(id: SourceChannelId): WebSourceChannel | null;
  setChannelEnabled(id: SourceChannelId, enabled: boolean): void;
}

/** 应用层使用的类型约束。 */
export type WebSourceMutationResult =
  | { readonly kind: 'task'; readonly task: WebTaskAccepted }
  | { readonly kind: 'tasks'; readonly tasks: readonly WebTaskAccepted[] }
  | { readonly kind: 'source'; readonly source: WebSource }
  | { readonly kind: 'channel'; readonly channel: WebSourceChannel };

/** 编排 Web 来源和渠道的启停、编辑与策略更新。 */
export class WebSourceService {
  readonly #repository: WebSourceRepository;
  readonly #sources: SourceManagementService;
  readonly #tasks: TaskService;
  readonly #schedules: Pick<SourceScheduleReconciliationService, 'changeAndReconcile'>;
  readonly #settings: SystemSettingsService;
  readonly #defaultIntervalMs: number;

  /** 执行应用组件对外暴露的操作。 */
  public constructor(input: {
    readonly repository: WebSourceRepository;
    readonly sources: SourceManagementService;
    readonly tasks: TaskService;
    readonly schedules: Pick<SourceScheduleReconciliationService, 'changeAndReconcile'>;
    readonly settings: SystemSettingsService;
    readonly defaultIntervalMs: number;
  }) {
    this.#repository = input.repository;
    this.#sources = input.sources;
    this.#tasks = input.tasks;
    this.#schedules = input.schedules;
    this.#settings = input.settings;
    this.#defaultIntervalMs = input.defaultIntervalMs;
  }

  /** 执行应用组件对外暴露的操作。 */
  public list(): readonly WebSource[] {
    return this.#repository.list().map((source) => webSourceSchema.parse(source));
  }

  /** 职位筛选只需要官网公司名称，不应为选项装配全部来源详情。 */
  public companyNames(): readonly string[] {
    return this.#repository.companyNames();
  }

  /** 查询官网列表展示的渠道及其物理来源，不包含已停用扩展的独占条目。 */
  public listChannels(): readonly WebSourceChannel[] {
    return this.#repository.listChannels().map((channel) => webSourceChannelSchema.parse(channel));
  }

  /** 为来源页签读取可见公司数量。 */
  public countVisibleCompanies(keyword?: string, industryChannelIds?: readonly string[]): number {
    return this.#repository.countVisibleCompanies(keyword, industryChannelIds);
  }

  /** 为官网面板读取该页公司的渠道详情。 */
  public listCompanyChannels(
    offset: number,
    limit: number,
    keyword?: string,
    industryChannelIds?: readonly string[],
  ): readonly WebSourceChannel[] {
    return this.#repository
      .listCompanyChannels(offset, limit, keyword, industryChannelIds)
      .map((channel) => webSourceChannelSchema.parse(channel));
  }

  /** 供全部同步提交渠道标识；每次写入仍由同步用例校验。 */
  public listSyncableChannelIds(
    keyword?: string,
    industryChannelIds?: readonly string[],
  ): readonly string[] {
    return this.#repository.listSyncableChannelIds(keyword, industryChannelIds);
  }

  /** 只投影本页的覆盖项和站点能力，不把适配器配置或其他公司的偏好发给前端。 */
  public settingsFor(channels: readonly WebSourceChannel[]): WebSourceSettings {
    const overrides = this.#settings.sourceScheduleOverrides();
    const collection = this.#settings.sourceCollectionOverrides();
    const result: WebSourceSettings = {
      defaultSchedule: globalSourceSchedule(this.#settings.get().sourceAutomation),
      defaultIntervalMs: this.#defaultIntervalMs,
      schedules: {},
      collection: {},
      pageSizes: {},
    };
    for (const channel of channels) {
      const schedule = channelSchedule(channel.id, channel.sources, overrides);
      if (schedule) result.schedules[channel.id] = schedule;
      for (const source of channel.sources) {
        const options = officialPageSizeOptions(source.adapterKey);
        if (options) result.pageSizes[source.id] = options;
        const saved = collection[source.id];
        if (saved) result.collection[source.id] = saved;
      }
    }
    return result;
  }

  /** 同一公司一次提交。先锁定当前可见目录，最后统一对账，任意字段出错回滚全部设置。 */
  public saveSettings(input: WebSourceSettingsMutation): void {
    const changes = webSourceSettingsMutationSchema.parse(input);
    this.#schedules.changeAndReconcile(() => {
      const channels = this.#repository.companyChannels(changes.companyId);
      const sources = new Map(
        channels.flatMap((channel) => channel.sources.map((s) => [s.id, s] as const)),
      );
      // 1、渠道启停和周期只作用于逻辑渠道。每次提交重新核对全局招聘类型。
      for (const [id, patch] of Object.entries(changes.channels)) {
        const channel = channels.find((item) => item.id === id);
        if (!channel || channel.supportStatus === 'blocked')
          throw new TypeError('渠道不可用，请刷新后重试。');
        if (
          (patch.enabled || patch.schedule?.enabled) &&
          channel.channel !== this.#sources.activeChannel()
        )
          throw new TypeError('请先在设置中切换同步招聘渠道。');
        if (patch.enabled !== undefined)
          this.#repository.setChannelEnabled(parseId(id, 'SourceChannel'), patch.enabled);
        if (patch.schedule !== undefined) {
          if (patch.schedule?.enabled) this.#sources.requireSyncReady();
          this.#settings.setChannelSchedule(channel, patch.schedule);
        }
      }
      // 2、固定容量站点不接受伪造的页长，独立采集参数不能写入其他公司。
      for (const [id, patch] of Object.entries(changes.collection)) {
        const source = sources.get(id);
        if (!source || source.supportStatus === 'blocked')
          throw new TypeError('来源不可用，请刷新后重试。');
        const options = officialPageSizeOptions(source.adapterKey);
        if (patch.pageSize !== undefined && (!options || patch.pageSize > options.max))
          throw new TypeError('每页职位数超出该来源允许的范围。');
      }
      if (Object.keys(changes.collection).length)
        this.#settings.setSourceCollection(changes.collection);
    });
  }

  /** 修改来源渠道并同步关联来源状态。 */
  public mutateChannel(input: WebSourceChannelMutation): WebSourceMutationResult {
    const mutation = webSourceChannelMutationSchema.parse(input);
    const channelId = parseId(mutation.channelId, 'SourceChannel');
    const channel = this.#repository.getChannel(channelId);
    if (!channel) throw new TypeError('Source channel not found.');
    if (mutation.kind === 'enable') {
      this.#schedules.changeAndReconcile(() => {
        this.#repository.setChannelEnabled(channelId, mutation.enabled);
      });
      return {
        kind: 'channel',
        channel: webSourceChannelSchema.parse(this.#repository.getChannel(channelId)),
      };
    }
    const results = this.#sources.enqueueChannelSync({
      channelIds: [channelId],
      idempotencyToken: mutation.idempotencyToken,
    });
    if (results.length === 0)
      throw new TypeError('Source channel has no enabled physical sources.');
    return { kind: 'tasks', tasks: results.map((result) => this.#task(result)) };
  }

  /** 修改单个来源配置并返回变更结果。 */
  public mutate(input: WebSourceMutation): WebSourceMutationResult {
    const mutation = webSourceMutationSchema.parse(input);
    const sourceId = parseId(mutation.sourceId, 'JobSource');
    const source = this.#repository.get(sourceId);
    if (!source) throw new TypeError('Source not found.');
    switch (mutation.kind) {
      case 'sync': {
        const result = this.#sources.enqueueSync({
          sourceIds: [sourceId],
          idempotencyToken: mutation.idempotencyToken,
        })[0];
        if (!result) throw new TypeError('Source sync task was not created.');
        return { kind: 'task', task: this.#task(result) };
      }
      case 'health': {
        if (source.extensionDisabled) throw new TypeError('所属扩展已禁用。');
        const result = this.#tasks.enqueue({
          taskType: 'source.health-check',
          payload: { sourceId },
          idempotencyKey: `source.health:${sourceId}:${mutation.idempotencyToken}`,
        });
        return { kind: 'task', task: this.#task(result) };
      }
      case 'enable':
        this.#schedules.changeAndReconcile(() => {
          this.#repository.setEnabled(sourceId, mutation.enabled);
        });
        return {
          kind: 'source',
          source: webSourceSchema.parse(this.#repository.get(sourceId)),
        };
      case 'schedule':
      case 'schedule-reset':
        // 原单来源入口也只能更新所属逻辑渠道，避免产生两套计划。
        this.saveSettings({
          companyId: source.companyId,
          channels: {
            [source.channelId]: {
              schedule:
                mutation.kind === 'schedule-reset'
                  ? null
                  : {
                      cronExpression: mutation.cronExpression,
                      timezone: mutation.timezone,
                      enabled: mutation.enabled,
                    },
            },
          },
          collection: {},
        });
        return { kind: 'source', source: webSourceSchema.parse(this.#repository.get(sourceId)) };
    }
  }

  /** 处理应用类内部的辅助逻辑。 */
  #task(result: ReturnType<TaskService['enqueue']>): WebTaskAccepted {
    return webTaskAcceptedSchema.parse({
      taskId: result.task.id,
      status: result.task.status,
      deduplicated: result.kind !== 'enqueued',
      statusUrl: `/api/tasks/${result.task.id}`,
    });
  }
}
