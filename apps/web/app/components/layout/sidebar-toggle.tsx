'use client';

import { useEffect, useState, type ReactElement } from 'react';
import { startupControl } from '../../../src/client/startup-clicks.js';
import styles from '../../app-shell.module.css';
import { Icon } from '../ui-icon.js';

/** 切换桌面侧栏，并将本浏览器的显示偏好保留到下次访问。 */
export function SidebarToggle({
  preferenceKey,
}: Readonly<{ preferenceKey: string }>): ReactElement {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(document.documentElement.hasAttribute('data-sidebar-collapsed'));
  }, []);

  function toggleSidebar(): void {
    const next = document.documentElement.toggleAttribute('data-sidebar-collapsed');
    setCollapsed(next);
    try {
      localStorage.setItem(preferenceKey, String(next));
    } catch {
      // 浏览器禁用本地存储时，当前页面仍可切换侧栏。
    }
  }

  return (
    <button
      className={styles.sidebarToggle}
      {...startupControl}
      type="button"
      aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
      aria-controls="main-navigation"
      aria-expanded={!collapsed}
      onClick={toggleSidebar}
    >
      <Icon name={collapsed ? 'sidebarExpand' : 'sidebarCollapse'} />
    </button>
  );
}
