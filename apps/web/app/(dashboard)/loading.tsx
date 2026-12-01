import type { ReactElement } from 'react';
import { DashboardHero } from '../_dashboard/dashboard-hero.js';
import { SectionLoading } from '../components/layout/section-loading.js';
import styles from '../page.module.css';

/** 工作台路由专用的预取外框，只渲染可用入口和加载状态。 */
export default function Loading(): ReactElement {
  return (
    <main id="main-content" className={styles.page} tabIndex={-1}>
      <DashboardHero />
      <SectionLoading label="正在加载日程" />
      <SectionLoading label="正在加载工作台概览" />
    </main>
  );
}
