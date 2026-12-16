import { cache, type ReactElement } from 'react';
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
import { getWebContainer } from '../../src/server/container.js';

import { DashboardSnapshot } from '../_dashboard/dashboard-snapshot.js';

export const dynamic = 'force-dynamic';
// 仅复用同一地址的短期导航结果，概览和日历仍按各自的刷新机制读取。
export const unstable_dynamicStaleTime = 5;

/** 同一请求中的行动提示与概览共用一次查询。 */
const readDashboard = cache(async () => {
  await browserTestRenderDelay('dashboard-overview');
  return { initial: (await getWebContainer()).services.dashboard.get(), at: Date.now() };
});

/** 单独加载日历，使用当前本地日期与既定查询范围。 */
async function renderCalendar(): Promise<ReactElement> {
  await browserTestRenderDelay('dashboard-calendar');
  const container = await getWebContainer();
  const calendarTimezone = 'Asia/Shanghai';
  const today = dateInTimezone(Date.now(), calendarTimezone);
  const initialMonth = monthStart(today);
  const calendarStart = calendarGrid(initialMonth).dateFrom;
  const calendarEnd = addDays(today, 90);
  const calendar = container.services.calendar.list({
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

/** 单独读取行动提示，保持其在日历之前的阅读顺序。 */
async function renderAction(): Promise<ReactElement | null> {
  return <DashboardSnapshot part="action" {...await readDashboard()} />;
}

/** 概览与行动提示保持同一读取时点。 */
async function renderOverview(): Promise<ReactElement> {
  return <DashboardSnapshot part="overview" {...await readDashboard()} />;
}

/** 先返回可操作的工作台外框，各数据区就绪后独立显示。 */
export default function DashboardPage(): ReactElement {
  return (
    <>
      {renderSection(renderAction(), null)}
      {renderSection(renderCalendar(), <SectionLoading label="正在加载日程" />)}
      {renderSection(renderOverview(), <SectionLoading label="正在加载工作台概览" />)}
      <DashboardResources />
    </>
  );
}
