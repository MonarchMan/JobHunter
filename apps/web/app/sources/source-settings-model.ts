import type {
  WebSourceChannel,
  WebSourceSettings,
  WebSourceSettingsMutation,
} from '@jobhunter/recruitment/contracts/web';
import { parseSchedule, scheduleExpression } from './schedule-model.js';

/** 文本草稿允许输入中间态。空值表示继承，显式 0 则只使用站点自己的频率限制。 */
export interface CollectionDraft {
  seconds: string;
  pageSize: string;
}

/** 计划只按渠道索引，物理来源切换不触碰时间和启停。 */
export interface ChannelDraft {
  enabled: boolean;
  schedule: WebSourceSettings['defaultSchedule'] | null;
}

/** 同一家公司内按渠道和物理入口分别保留修改。 */
interface SettingsDraft {
  plans: Record<string, ChannelDraft>;
  collection: Record<string, CollectionDraft>;
}

/** 采集参数错误用于定位对应的入口与输入框。 */
interface CollectionIssue {
  id: string;
  field: keyof CollectionDraft;
  message: string;
}

/** 按打开时的配置建立比较基线，列表自动刷新不能覆盖未提交的输入。 */
export function settingsDraft(
  channels: readonly WebSourceChannel[],
  settings: WebSourceSettings,
): SettingsDraft {
  const plans: Record<string, ChannelDraft> = {};
  const collection: Record<string, CollectionDraft> = {};
  for (const channel of channels) {
    plans[channel.id] = {
      enabled: channel.enabled,
      schedule: settings.schedules[channel.id] ?? null,
    };
    for (const source of channel.sources) {
      const saved = settings.collection[source.id];
      collection[source.id] = {
        seconds:
          saved?.requestIntervalMs === undefined ? '' : String(saved.requestIntervalMs / 1000),
        pageSize: String(saved?.pageSize ?? ''),
      };
    }
  }
  return { plans, collection };
}

/** 比较可视化周期，保留旧 cron 的原文及其时区。 */
export function samePlan(a: ChannelDraft['schedule'], b: ChannelDraft['schedule']): boolean {
  if (!a || !b) return a === b;
  return (
    a.enabled === b.enabled &&
    a.timezone === b.timezone &&
    scheduleExpression(parseSchedule(a.cronExpression)) ===
      scheduleExpression(parseSchedule(b.cronExpression))
  );
}

/** 校验全部标签页，错误包含入口和字段，提交时可跳回首个出错位置。 */
export function settingsChanges(
  companyId: string,
  settings: WebSourceSettings,
  initial: SettingsDraft,
  draft: SettingsDraft,
): { changes: WebSourceSettingsMutation; errors: CollectionIssue[]; dirty: boolean } {
  const changes: WebSourceSettingsMutation = { companyId, channels: {}, collection: {} };
  const errors: CollectionIssue[] = [];
  for (const [id, plan] of Object.entries(draft.plans)) {
    const previous = initial.plans[id];
    if (!previous) continue;
    const enabled = previous.enabled !== plan.enabled;
    const schedule = !samePlan(previous.schedule, plan.schedule);
    if (enabled || schedule)
      changes.channels[id] = {
        ...(enabled ? { enabled: plan.enabled } : {}),
        ...(schedule ? { schedule: plan.schedule } : {}),
      };
  }
  for (const [id, input] of Object.entries(draft.collection)) {
    const previous = initial.collection[id];
    if (!previous || (previous.seconds === input.seconds && previous.pageSize === input.pageSize))
      continue;
    const seconds = Number(input.seconds);
    const requestIntervalMs = Math.round(seconds * 1000);
    if (
      !Number.isFinite(seconds) ||
      seconds < 0 ||
      seconds > 60 ||
      seconds !== requestIntervalMs / 1000
    )
      errors.push({ id, field: 'seconds', message: '请输入 0 至 60 秒，最多保留三位小数。' });
    const max = settings.pageSizes[id]?.max ?? 0;
    const size = Number(input.pageSize);
    if (input.pageSize && (!Number.isInteger(size) || size < 1 || size > max))
      errors.push({ id, field: 'pageSize', message: `请输入 1 至 ${String(max)} 之间的整数。` });
    changes.collection[id] = {
      ...(input.seconds ? { requestIntervalMs } : {}),
      ...(input.pageSize ? { pageSize: size } : {}),
    };
  }
  return {
    changes,
    errors,
    dirty: Boolean(Object.keys(changes.channels).length || Object.keys(changes.collection).length),
  };
}
