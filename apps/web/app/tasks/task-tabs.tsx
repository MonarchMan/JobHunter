import type { ReactElement, ReactNode } from 'react';
import { PageTabs } from '../components/layout/page-tabs.js';
/** 任务页的地址化视图切换，刷新及浏览器返回保留当前 tab。 */
export function TaskTabs({
  view,
  summary,
}: {
  view: 'tasks' | 'usage' | 'pricing';
  summary?: ReactNode;
}): ReactElement {
  return (
    <PageTabs
      label="任务视图"
      items={[
        { href: '/tasks', label: '任务与Agent', active: view === 'tasks' },
        { href: '/tasks?tab=usage', label: <>用量统计{summary}</>, active: view === 'usage' },
        { href: '/tasks?tab=pricing', label: '模型定价', active: view === 'pricing' },
      ]}
    />
  );
}
