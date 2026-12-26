import { z } from 'zod';
import {
  defaultSyncWeekday,
  syncCronExpression,
  syncWeekdaySchema,
} from '../contracts/sync-schedule.js';

/** 工作流设置、Web 快照与来源计划对账共用同一份全局同步策略。 */
export const sourceAutomationSettingSchema = z
  .object({
    enabled: z.boolean(),
    frequency: z.enum(['daily', 'weekly']),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    weekday: syncWeekdaySchema.default(defaultSyncWeekday),
  })
  .strict();
export type SourceAutomationPolicy = Readonly<z.input<typeof sourceAutomationSettingSchema>>;

/** 单独计划只覆盖频率、时区与启停，来源和渠道的有效性仍由调度对账约束。 */
export const sourceScheduleSchema = z
  .object({
    cronExpression: z.string().trim().min(1).max(100),
    timezone: z.string().trim().min(1).max(100),
    enabled: z.boolean(),
  })
  .strict();
export type SourceScheduleOverride = z.infer<typeof sourceScheduleSchema>;
export const sourceScheduleOverridesSchema = z.record(z.uuid(), sourceScheduleSchema);

/** 抽屉恢复默认和周期对账共用同一个全局同步计划。 */
export function globalSourceSchedule(automation: SourceAutomationPolicy): SourceScheduleOverride {
  return {
    enabled: automation.enabled,
    timezone: 'Asia/Shanghai',
    cronExpression: syncCronExpression(automation.time, automation.frequency, automation.weekday),
  };
}

/** 渠道仅有一份计划。旧覆盖优先采用主入口，排序不受启停、分页和选中入口影响。 */
export function channelSchedule(
  channelId: string,
  members: readonly { id: string; coverageRole: string; adapterKey: string }[],
  overrides: Readonly<Record<string, SourceScheduleOverride>>,
): SourceScheduleOverride | undefined {
  if (overrides[channelId]) return overrides[channelId];
  const previous = members
    .filter((member) => overrides[member.id])
    .sort(
      (a, b) =>
        a.coverageRole.localeCompare(b.coverageRole) || a.adapterKey.localeCompare(b.adapterKey),
    )[0];
  return previous ? overrides[previous.id] : undefined;
}
