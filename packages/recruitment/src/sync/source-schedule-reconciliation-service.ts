import { channelGroups, syncTarget } from './channel-groups.js';
import type { SourceScheduleRepository, SourceSyncChannel } from '../ports/source-management.js';
import type { ScheduleService } from '@jobhunter/common/tasks';
import type { JobIntakePolicy } from '../contracts/job-intake.js';
import type { SourceScheduleOverride } from '../settings/source-schedule.js';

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
    const automation = this.#automation();
    const overrides = this.#overrides();
    const [hour, minute] = automation.time.split(':').map(Number);
    const cronExpression = `${String(minute)} ${String(hour)} * * ${automation.frequency === 'weekly' ? '1' : '*'}`;
    let enabled = 0;
    const sources = this.#sources.list();
    // 1、先应用各来源的覆盖设置，再合并同渠道同周期的有效来源。
    const plans = new Map(
      sources.map((source) => {
        const override = overrides[source.id];
        return [
          source.id,
          {
            cronExpression: override?.cronExpression ?? cronExpression,
            timezone: override?.timezone ?? 'Asia/Shanghai',
            enabled:
              (override?.enabled ?? automation.enabled) &&
              ready &&
              source.channel === activeChannel &&
              source.effectiveEnabled &&
              !source.extensionDisabled,
          },
        ];
      }),
    );
    const groups = channelGroups(
      sources.filter((s) => plans.get(s.id)?.enabled),
      (s) => JSON.stringify(plans.get(s.id)),
    );
    const leaders = new Map(groups.map((group) => [group[0]?.id, group]));
    // 2、显式停用其余物理来源的旧计划，防止重复触发。
    for (const source of sources) {
      const plan = plans.get(source.id);
      if (!plan) throw new Error('Missing schedule.');
      const group = leaders.get(source.id);
      this.#schedules.upsert({
        id: source.id,
        scheduleKey: `source.sync:${source.id}`,
        taskType: 'source.sync',
        payload: { ...syncTarget(group ?? [source]), trigger: 'schedule' },
        cronExpression: plan.cronExpression,
        timezone: plan.timezone,
        enabled: !!group,
      });
      if (group) enabled++;
    }
    return { total: sources.length, enabled };
  }
}
