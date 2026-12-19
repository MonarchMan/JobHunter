import type { ReactElement, ReactNode } from 'react';
import { NavigationLink } from '../components/layout/navigation-pending.js';
import type { WebDashboardNextAction } from '../../src/shared/dashboard-contracts.js';
import styles from './dashboard-next-action.module.css';

/** 日程下方的任务与用量共用卡片结构，保留独立的标题和明细入口。 */
export function DashboardDailyCard({
  id,
  title,
  href,
  link,
  children,
}: Readonly<{
  id: string;
  title: string;
  href: string;
  link: string;
  children: ReactNode;
}>): ReactElement {
  return (
    <section className={styles.dailyCard} aria-labelledby={id}>
      <div className={styles.actionState}>
        <div className={styles.content}>
          <h2 id={id} className={styles.title}>
            {title}
          </h2>
          {children != null && <p className={styles.message}>{children}</p>}
        </div>
        <NavigationLink className={[styles.action, styles.dailyAction].join(' ')} href={href}>
          {link} <span aria-hidden="true">→</span>
        </NavigationLink>
      </div>
    </section>
  );
}

/** 任务状态已经常驻日程下方，页首只保留初始化和新匹配引导。 */
export function DashboardNextAction({
  action,
}: Readonly<{ action: WebDashboardNextAction }>): ReactElement | null {
  if (action.type === 'handle_failures' || action.type === 'all_good') return null;
  const job = action.type === 'review_matches' ? action.topJob : null;
  return (
    <section className={styles.container} aria-labelledby="next-step-title">
      <div className={styles.actionState}>
        <span className={styles.cursorIcon} aria-hidden="true">
          ▎
        </span>
        <div className={styles.content}>
          <h2 id="next-step-title" className={styles.title}>
            下一步
          </h2>
          <p className={styles.message}>{action.message}</p>
          {job ? (
            <div className={styles.topJobPreview}>
              <strong>{job.companyName}</strong>
              <span className={styles.separator}>·</span>
              {job.title}
              <span className={styles.separator}>·</span>
              <span className={styles.score}>{job.score} 分</span>
            </div>
          ) : null}
        </div>
        <NavigationLink className={styles.action} href={action.href}>
          {action.type === 'review_matches' ? '查看' : '前往'} <span aria-hidden="true">→</span>
        </NavigationLink>
      </div>
    </section>
  );
}
