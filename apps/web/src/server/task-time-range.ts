import { z } from 'zod';

const rangeSchema = z.enum(['today', '7d', '30d', 'all']).catch('today');
const day = 86_400_000;

/** 工作台和诊断列表共用北京时间当天的含首不含尾边界。 */
export function taskDayBounds(now = Date.now()): { since: number; before: number } {
  const offset = 8 * 3_600_000;
  const since = Math.floor((now + offset) / day) * day - offset;
  return { since, before: since + day };
}

/** Web 诊断筛选按北京时间自然日转换为含首不含尾的边界，全部不限定时间。 */
export function taskTimeRange(
  value: unknown,
  now = Date.now(),
): {
  readonly range: z.infer<typeof rangeSchema>;
  readonly since?: number;
  readonly before?: number;
} {
  const range = rangeSchema.parse(value);
  if (range === 'all') return { range };
  const { since, before } = taskDayBounds(now);
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 1;
  return { range, since: since - (days - 1) * day, before };
}
