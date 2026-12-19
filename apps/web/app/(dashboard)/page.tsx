import { cache, type ReactElement } from 'react';
import { cookies } from 'next/headers.js';
import { renderSection } from '../components/layout/render-section.js';
import { SectionLoading } from '../components/layout/section-loading.js';
import { browserTestRenderDelay } from '../../src/server/browser-test-render-delay.js';
import { DashboardResources } from '../_dashboard/dashboard-resources.js';
import { DashboardCalendar } from '../_dashboard/dashboard-calendar.js';
import {
  addDays,
  calendarGrid,
  dateInTimezone,
  monthStart,
} from '../_dashboard/dashboard-calendar-date.js';
import { getWebQueries } from '../../src/server/web-queries.js';
import { taskDayBounds } from '../../src/server/task-time-range.js';
import { DashboardSnapshot } from '../_dashboard/dashboard-snapshot.js';
import { DashboardUsage } from '../_dashboard/dashboard-usage.js';
import styles from '../page.module.css';

export const dynamic = 'force-dynamic';
// 仅复用同一地址的短期导航结果，概览和日历仍按各自的刷新机制读取。
export const unstable_dynamicStaleTime = 5;

/** 同一请求中的行动提示、任务和概览共用一次查询。 */
const readDashboard = cache(async () => {
  await browserTestRenderDelay('dashboard-overview');
  return { initial: (await getWebQueries()).dashboard.get(), at: Date.now() };
});

/** 单独加载日历，使用当前本地日期与既定查询范围。 */
async function renderCalendar(): Promise<ReactElement> {
  await browserTestRenderDelay('dashboard-calendar');
  const queries = await getWebQueries();
  const calendarTimezone = 'Asia/Shanghai';
  const today = dateInTimezone(Date.now(), calendarTimezone);
  const initialMonth = monthStart(today);
  const calendarStart = calendarGrid(initialMonth).dateFrom;
  const calendarEnd = addDays(today, 90);
  const calendar = queries.calendar.list({
    dateFrom: calendarStart,
    dateTo: calendarEnd,
    timezone: calendarTimezone,
  });

  return (
    <DashboardCalendar
      initialItems={calendar.items}
      at={Date.now()}
      initialMonth={initialMonth}
      today={today}
      timezone={calendarTimezone}
    />
  );
}

/** 各区块独立显示，初始化和新匹配引导仍位于日历上方。 */
async function renderSnapshot(part: 'action' | 'tasks' | 'overview'): Promise<ReactElement> {
  return <DashboardSnapshot part={part} {...await readDashboard()} />;
}

/** 只读取今日全量请求的合计，不加载趋势、分组和请求明细。 */
async function renderUsage(): Promise<ReactElement> {
  const [queries, saved] = await Promise.all([getWebQueries(), cookies()]);
  const currency = saved.get('usage-currency')?.value === 'CNY' ? 'CNY' : 'USD';
  const at = Date.now();
  return (
    <DashboardUsage
      initial={queries.usage.today(currency, at)}
      at={at}
      currency={currency}
      nextDay={taskDayBounds(at).before}
    />
  );
}

/** 先返回可操作的工作台外框，各数据区就绪后独立显示。 */
export default function DashboardPage(): ReactElement {
  return (
    <>
      {renderSection(renderSnapshot('action'), null)}
      {renderSection(renderCalendar(), <SectionLoading label="正在加载日程" />)}
      <div className={styles.daily}>
        {renderSection(renderSnapshot('tasks'), <SectionLoading label="正在加载任务状态" />)}
        {renderSection(renderUsage(), <SectionLoading label="正在加载今日用量" />)}
      </div>
      {renderSection(renderSnapshot('overview'), <SectionLoading label="正在加载工作台概览" />)}
      <DashboardResources />
    </>
  );
}
