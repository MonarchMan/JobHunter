/** 今日摘要按固定顺序展示，空选择隐藏摘要；缺省只展示金额。 */
export const todayMetrics = [
  ['cost', '金额'],
  ['tokens', 'Token'],
  ['requests', '请求数'],
  ['hitRate', '命中率'],
] as const;
export type TodayMetric = (typeof todayMetrics)[number][0];

export function readTodayItems(value: string | undefined): TodayMetric[] {
  const selected = (value ?? 'cost').split(',');
  return todayMetrics
    .map(([key]) => key)
    .filter((key) => selected.includes(key))
    .slice(0, 2);
}
