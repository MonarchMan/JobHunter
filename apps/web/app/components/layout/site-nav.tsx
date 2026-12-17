'use client';

import { usePathname } from 'next/navigation.js';
import type { ReactElement } from 'react';
import { memo, useRef } from 'react';
import { Icon } from '../ui-icon.js';
import { NavigationLink } from './navigation-pending.js';
import styles from './site-nav.module.css';

const primaryLinks = [
  { href: '/', label: '工作台', icon: 'dashboard' },
  { href: '/jobs', label: '职位', icon: 'jobs' },
  { href: '/interview', label: '面试准备', shortLabel: '面试', icon: 'interview' },
  { href: '/my', label: '我的', shortLabel: '我的', icon: 'profile' },
] as const;

const secondaryLinks = [
  { href: '/sources', label: '来源', icon: 'sources' },
  { href: '/tasks', label: '任务', icon: 'tasks' },
  { href: '/extensions', label: '扩展', icon: 'extension' },
  { href: '/settings', label: '设置', icon: 'settings' },
] as const;

function isCurrentPath(pathname: string, href: string): boolean {
  if (href === '/my') {
    return (
      pathname === '/my' ||
      pathname === '/profile' ||
      pathname.startsWith('/profile/') ||
      pathname === '/applications' ||
      pathname.startsWith('/applications/')
    );
  }
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

/** 链接定义固定，跨页时只更新离开和进入的两个菜单项。 */
const MenuLink = memo(function MenuLink({
  link,
  current,
  secondary = false,
}: {
  link: (typeof primaryLinks)[number] | (typeof secondaryLinks)[number];
  current: boolean;
  secondary?: boolean;
}): ReactElement {
  return (
    <NavigationLink
      className={[styles.link, secondary && styles.secondary, current && styles.current]
        .filter(Boolean)
        .join(' ')}
      href={link.href}
      // 非当前菜单悬停即完整预热，避免点击后才编译路由和拉取页面数据。
      prefetch={!current ? 'intent' : false}
      aria-current={current ? 'page' : undefined}
    >
      <Icon name={link.icon} />
      <span className={styles.fullLabel}>{link.label}</span>
      {!secondary && (
        <span className={styles.shortLabel}>
          {'shortLabel' in link ? link.shortLabel : link.label}
        </span>
      )}
    </NavigationLink>
  );
});

export function SiteNav(): ReactElement {
  const pathname = usePathname();
  const moreNavigationReference = useRef<HTMLDetailsElement>(null);
  const secondaryActive = secondaryLinks.some((link) => isCurrentPath(pathname, link.href));

  return (
    <nav id="main-navigation" className={styles.nav} aria-label="主导航">
      {primaryLinks.map((link) => (
        <MenuLink key={link.href} link={link} current={isCurrentPath(pathname, link.href)} />
      ))}
      {secondaryLinks.map((link) => (
        <MenuLink
          key={link.href}
          link={link}
          current={isCurrentPath(pathname, link.href)}
          secondary
        />
      ))}
      <details
        ref={moreNavigationReference}
        className={styles.more}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            moreNavigationReference.current?.removeAttribute('open');
            moreNavigationReference.current?.querySelector('summary')?.focus();
          }
        }}
      >
        <summary
          className={[styles.link, secondaryActive ? styles.current : undefined]
            .filter(Boolean)
            .join(' ')}
        >
          <Icon name="more" />
          更多
        </summary>
        <div className={styles.moreMenu}>
          {secondaryLinks.map((link) => {
            const current = isCurrentPath(pathname, link.href);
            return (
              <NavigationLink
                className={[styles.moreLink, current ? styles.moreLinkCurrent : undefined]
                  .filter(Boolean)
                  .join(' ')}
                href={link.href}
                prefetch={!current ? 'intent' : false}
                aria-current={current ? 'page' : undefined}
                key={link.href}
                onClick={() => moreNavigationReference.current?.removeAttribute('open')}
              >
                <Icon name={link.icon} />
                {link.label}
              </NavigationLink>
            );
          })}
        </div>
      </details>
    </nav>
  );
}
