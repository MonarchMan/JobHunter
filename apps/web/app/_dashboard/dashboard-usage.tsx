'use client';

import type { UsageTotals } from '@jobhunter/common/usage';
import { useRouter } from 'next/navigation.js';
import { useEffect, type ReactElement } from 'react';
import { formatTodayCost, useTodayUsage } from '../components/today-usage.js';
import { DashboardDailyCard } from './dashboard-next-action.js';

/** 工作台始终显示当天费用，独立于任务页签上的可选摘要指标。 */
export function DashboardUsage({
  initial,
  at,
  currency,
  nextDay,
}: {
  initial: UsageTotals;
  at: number;
  currency: 'USD' | 'CNY';
  nextDay: number;
}): ReactElement {
  const today = useTodayUsage(initial, at, currency);
  const router = useRouter();
  useEffect(() => {
    // 北京时间跨日时即使没有写入，也需同时刷新日程、任务和账单。
    const timer = window.setTimeout(
      () => {
        router.refresh();
      },
      Math.max(0, nextDay - Date.now()),
    );
    return () => {
      window.clearTimeout(timer);
    };
  }, [nextDay, router]);

  return (
    <DashboardDailyCard
      id="today-usage-title"
      title="今日用量"
      href="/tasks?tab=usage&range=today"
      link="查看用量"
    >
      <strong>{formatTodayCost(today.cost, currency)}</strong>
    </DashboardDailyCard>
  );
}
