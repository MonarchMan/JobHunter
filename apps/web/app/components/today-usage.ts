import type { UsageTotals } from '@jobhunter/common/usage';
import { usePageSnapshot } from '../../src/client/use-page-snapshot.js';

/** 工作台按显示币种订阅今日账本。 */
export function useTodayUsage(
  initial: UsageTotals,
  at: number,
  currency: 'USD' | 'CNY',
  search: string | null = null,
  paused = false,
): UsageTotals {
  const query = search ?? 'summary=1&currency=' + currency;
  const { data } = usePageSnapshot<{ todayTotal: UsageTotals }>(
    'usage',
    query,
    '/api/tasks/usage?' + query,
    search ? undefined : { todayTotal: initial },
    at,
    !search && !paused,
  );
  return data?.todayTotal ?? initial;
}

/** 金额已经按显示币种汇总，全部未定价与当日零消费分开展示。 */
export function formatTodayCost(cost: number | null, currency: 'USD' | 'CNY'): string {
  if (cost === null) return '—';
  return new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
  }).format(cost / 1e6);
}
