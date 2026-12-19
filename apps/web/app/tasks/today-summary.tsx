'use client';
import type { ReactElement } from 'react';
import type { UsageSnapshot } from '../../src/server/usage-page.js';
import { useTaskPause } from './task-auto-refresh.js';
import { formatTodayCost, useTodayUsage } from '../components/today-usage.js';
import type { TodayMetric } from './usage-display.js';
import usageStyles from './usage.module.css';

/** 用量页观察同一份报告，其他页签仅重读今日小计，遵守暂停开关。 */
export function TodayMetrics({
  initial,
  at,
  search,
  currency,
  items,
}: {
  initial: UsageSnapshot['todayTotal'];
  search: string | null;
  at: number;
  currency: 'USD' | 'CNY';
  items: TodayMetric[];
}): ReactElement | null {
  const [paused] = useTaskPause();
  const t = useTodayUsage(initial, at, currency, search, paused);
  if (!t.requests) return null;
  const values = {
    cost: t.cost !== null && t.cost > 0 ? formatTodayCost(t.cost, currency) : null,
    tokens:
      t.tokens > 0
        ? new Intl.NumberFormat('zh-CN', { notation: 'compact' }).format(t.tokens) + ' Tokens'
        : null,
    requests: String(t.requests) + ' 次',
    hitRate: t.cacheInput ? ((t.cacheRead / t.cacheInput) * 100).toFixed(1) + '%' : null,
  };
  const parts = items.map((key) => values[key]).filter(Boolean);
  return parts.length ? (
    <small className={usageStyles.today} aria-label={'今日 ' + parts.join(' · ')}>
      今日 {parts.join(' · ')}
    </small>
  ) : null;
}
