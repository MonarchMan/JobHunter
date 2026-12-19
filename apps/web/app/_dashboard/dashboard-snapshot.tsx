'use client';

import type { ReactElement } from 'react';
import type { WebDashboard } from '../../src/shared/dashboard-contracts.js';
import { dashboardTaskAction } from '../../src/shared/dashboard-task-action.js';
import { usePageSnapshot } from '../../src/client/use-page-snapshot.js';
import { DashboardDailyCard, DashboardNextAction } from './dashboard-next-action.js';
import { DashboardHighlightJobs } from '../_dashboard/dashboard-highlight-jobs.js';
import { DashboardSteps } from '../_dashboard/dashboard-steps.js';
import { MetricCard } from '../_dashboard/metric-card.js';
import styles from '../page.module.css';

/** 引导、任务卡和概览共用一份工作台快照，变更后只刷新一次。 */
export function DashboardSnapshot({
  part,
  initial,
  at,
}: {
  part: 'action' | 'tasks' | 'overview';
  initial: WebDashboard;
  at: number;
}): ReactElement | null {
  const dashboard = usePageSnapshot('dashboard', '', '/api/dashboard', initial, at).data ?? initial;
  if (part === 'action')
    return dashboard.nextAction ? <DashboardNextAction action={dashboard.nextAction} /> : null;
  if (part === 'tasks') {
    const action = dashboardTaskAction(dashboard.tasks.attentionToday);
    const needsAttention = action.type === 'handle_failures';
    return (
      <DashboardDailyCard
        id="next-action-title"
        title={needsAttention ? '需要处理' : action.message}
        href={needsAttention ? action.href : '/tasks?range=today'}
        link="查看任务"
      >
        {needsAttention ? action.message : null}
      </DashboardDailyCard>
    );
  }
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
