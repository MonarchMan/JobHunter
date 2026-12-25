import { channelGroups, syncTarget } from './channel-groups.js';
import type { SourceScheduleRepository, SourceSyncChannel } from '../ports/source-management.js';
import type { ScheduleService } from '@jobhunter/common/tasks';
import type { JobIntakePolicy } from '../contracts/job-intake.js';
import {
  channelSchedule,
  globalSourceSchedule,
  type SourceScheduleOverride,
} from '../settings/source-schedule.js';

/** 来源同步自动化策略，由入口装配提供设置快照。 */
export interface SourceAutomationPolicy {
  readonly enabled: boolean;
  readonly frequency: 'daily' | 'weekly';
  readonly time: string;
}

/** 根据来源启用状态对公共周期配置进行幂等对账。 */
export class SourceScheduleReconciliationService {
  readonly #sources: SourceScheduleRepository;
  readonly #schedules: Pick<ScheduleService, 'upsert'>;
  readonly #jobIntakePolicy: JobIntakePolicy;
  readonly #activeChannel: () => SourceSyncChannel;
  readonly #automation: () => SourceAutomationPolicy;
  readonly #overrides: () => Readonly<Record<string, SourceScheduleOverride>>;

  /** 执行应用组件对外暴露的操作。 */
  public constructor(input: {
    readonly sources: SourceScheduleRepository;
    readonly schedules: Pick<ScheduleService, 'upsert'>;
    readonly jobIntakePolicy: JobIntakePolicy;
    readonly activeChannel: () => SourceSyncChannel;
    readonly automation: () => SourceAutomationPolicy;
    readonly overrides?: () => Readonly<Record<string, SourceScheduleOverride>>;
  }) {
    this.#sources = input.sources;
    this.#schedules = input.schedules;
    this.#jobIntakePolicy = input.jobIntakePolicy;
    this.#activeChannel = input.activeChannel;
    this.#automation = input.automation;
    this.#overrides = input.overrides ?? (() => ({}));
  }

  /** 在同一个写事务中按最新设置创建、更新或停用来源调度。 */
  public reconcile(): { readonly total: number; readonly enabled: number } {
    return this.#sources.withScheduleTransaction(() => this.#reconcileSchedules());
  }

  /** 先取得写锁，再变更招聘偏好或来源开关，计划重组失败时一并回滚。 */
  public changeAndReconcile<T>(change: () => T): T {
    return this.#sources.withScheduleTransaction(() => {
      const result = change();
      this.#reconcileSchedules();
      return result;
    });
  }

  /** 读取扩展和渠道的当前快照，统计实际启用的计划数。 */
  #reconcileSchedules(): { readonly total: number; readonly enabled: number } {
    const ready = this.#jobIntakePolicy.isReady();
    const activeChannel = this.#activeChannel();
    const fallback = globalSourceSchedule(this.#automation());
    const overrides = this.#overrides();
    let enabled = 0;
    const sources = this.#sources.list();
    // 1、先选逻辑渠道的计划，再筛选能参与本轮的物理来源。
    for (const members of channelGroups(sources)) {
      const first = members[0];
      if (!first) continue;
      const plan = channelSchedule(first.channelId, members, overrides) ?? fallback;
      const group =
        plan.enabled && ready && first.channel === activeChannel
          ? members.filter((source) => source.effectiveEnabled && !source.extensionDisabled)
          : [];
      // 2、仅由首个有效入口承载周期任务，保留其他入口的稳定调度键并停用。
      for (const source of members) {
        const leader = source === group[0];
        this.#schedules.upsert({
          id: source.id,
          scheduleKey: `source.sync:${source.id}`,
          taskType: 'source.sync',
          payload: { ...syncTarget(leader ? group : [source]), trigger: 'schedule' },
          cronExpression: plan.cronExpression,
          timezone: plan.timezone,
          enabled: leader,
        });
        if (leader) enabled++;
      }
    }
    return { total: sources.length, enabled };
  }
}
