import { z } from 'zod';

/** 与 cron 的星期字段一致，周日为 0，缺失星期的旧计划沿用周一。 */
export const syncWeekdaySchema = z.number().int().min(0).max(6);
export const defaultSyncWeekday = 1;

/** 官网来源和邮箱共用本地执行时间的转换，每日同步不限制星期。 */
export function syncCronExpression(
  time: string,
  frequency: 'daily' | 'weekly',
  weekday: number = defaultSyncWeekday,
): string {
  const [hour, minute] = time.split(':').map(Number);
  return `${String(minute)} ${String(hour)} * * ${frequency === 'weekly' ? String(weekday) : '*'}`;
}
