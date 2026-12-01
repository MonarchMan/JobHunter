import { cache, Suspense, type ReactElement } from 'react';
import { SectionLoading } from '../components/layout/section-loading.js';
import { browserTestRenderDelay } from '../../src/server/browser-test-render-delay.js';
import { DashboardHero } from '../_dashboard/dashboard-hero.js';
import { DashboardNextAction } from '../_dashboard/dashboard-next-action.js';
import { DashboardHighlightJobs } from '../_dashboard/dashboard-highlight-jobs.js';
import { DashboardSteps } from '../_dashboard/dashboard-steps.js';
import { DashboardResources } from '../_dashboard/dashboard-resources.js';
import { MetricCard } from '../_dashboard/metric-card.js';
import { DashboardCalendar } from '../_dashboard/dashboard-calendar.js';
import {
  addDays,
  calendarGrid,
  dateInTimezone,
  monthStart,
} from '../_dashboard/dashboard-calendar-date.js';
import { getWebContainer } from '../../src/server/container.js';
import styles from '../page.module.css';

export const dynamic = 'force-dynamic';

/** 同一请求中的行动提示与概览共用一次查询。 */
const readDashboard = cache(async () => {
  await browserTestRenderDelay('dashboard-overview');
  return (await getWebContainer()).services.dashboard.get();
});

/** 单独加载日历，使用当前本地日期与既定查询范围。 */
async function CalendarSection(): Promise<ReactElement> {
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
      initialMonth={initialMonth}
      today={today}
      timezone={calendarTimezone}
    />
  );
}

/** 单独读取行动提示，保持其在日历之前的阅读顺序。 */
async function ActionSection(): Promise<ReactElement | null> {
  const { nextAction } = await readDashboard();
  return nextAction ? <DashboardNextAction action={nextAction} /> : null;
}

/** 核心指标、精选职位与初始化步骤来自同一份快照。 */
async function OverviewSection(): Promise<ReactElement> {
  const dashboard = await readDashboard();
  return (
    <>
      <section className={styles.overview} aria-labelledby="snapshot-title">
        <div className="section-heading">
          <div>
            <h2 id="snapshot-title">工作台概览</h2>
          </div>
        </div>
        <div className={styles.metrics} aria-label="核心指标">
          <MetricCard
            label="在招职位"
            value={dashboard.activeJobs}
            detail="当前可申请职位"
            href="/jobs"
            tone="primary"
          />
          <MetricCard
            label="当前匹配"
            value={dashboard.currentMatches}
            detail="排除项之外"
            href="/jobs?sort=score_desc"
            tone="violet"
          />
          <MetricCard
            label="来源健康"
            value={`${String(dashboard.sources.healthy)}/${String(dashboard.sources.total)}`}
            detail="已启用官网来源"
            href="/sources"
            tone="blue"
          />
          <MetricCard
            label="待办任务"
            value={dashboard.tasks.pending}
            detail={`${String(dashboard.tasks.failed)} 个失败任务`}
            href="/tasks"
            tone="amber"
          />
        </div>
      </section>

      <DashboardHighlightJobs jobs={dashboard.highlightJobs} />

      <div className={styles.setup}>
        <DashboardSteps
          hasProfile={dashboard.hasProfile}
          hasSources={dashboard.sources.total > 0}
          hasJobs={dashboard.activeJobs > 0}
        />
      </div>
    </>
  );
}

/** 先返回可操作的工作台外框，各数据区就绪后独立显示。 */
export default function DashboardPage(): ReactElement {
  return (
    <main id="main-content" className={styles.page} tabIndex={-1}>
      <DashboardHero />
      <Suspense fallback={null}>
        <ActionSection />
      </Suspense>
      <Suspense fallback={<SectionLoading label="正在加载日程" />}>
        <CalendarSection />
      </Suspense>
      <Suspense fallback={<SectionLoading label="正在加载工作台概览" />}>
        <OverviewSection />
      </Suspense>
      <DashboardResources />
    </main>
  );
}
