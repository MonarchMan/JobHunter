'use client';

import { usePathname } from 'next/navigation.js';
import type { ReactElement } from 'react';
import { PageTabs } from '../components/layout/page-tabs.js';
import { Icon, type IconName } from '../components/ui-icon.js';
import styles from './interview-navigation.module.css';

const sections = [
  { href: '/interview', label: 'AI 模拟面试', icon: 'interview' },
  { href: '/interview/experiences', label: '历史面经', icon: 'edit' },
  { href: '/interview/research', label: '网友面经', icon: 'search' },
] as const satisfies readonly { href: string; label: string; icon: IconName }[];

/** 三个入口共用分区导航；详情页沿用对应分区，并以详情标题作为主标题。 */
export function InterviewSectionNav(): ReactElement {
  const pathname = usePathname();
  return (
    <div className={styles.header}>
      <span className={styles.title}>面试准备</span>
      <PageTabs
        label="面试准备"
        heading={sections.some((section) => section.href === pathname)}
        items={sections.map((section) => {
          const current =
            section.href === '/interview'
              ? pathname === '/interview' || pathname.startsWith('/interview/projects/')
              : pathname.startsWith(section.href);
          return {
            href: section.href,
            label: (
              <>
                <Icon name={section.icon} size={16} />
                {section.label}
              </>
            ),
            active: current,
          };
        })}
      />
    </div>
  );
}
