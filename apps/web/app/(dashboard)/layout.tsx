import type { ReactElement, ReactNode } from 'react';
import { DashboardHero } from '../_dashboard/dashboard-hero.js';
import styles from '../page.module.css';

/** 路由等待与数据就绪共用同一组入口，流式切换不替换用户正在操作的链接。 */
export default function DashboardLayout({ children }: { children: ReactNode }): ReactElement {
  return (
    <main id="main-content" className={styles.page} tabIndex={-1}>
      <DashboardHero />
      {children}
    </main>
  );
}
