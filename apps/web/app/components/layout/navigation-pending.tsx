'use client';

import NextLink, { useLinkStatus } from 'next/link.js';
import type { ComponentProps, ReactElement } from 'react';
import styles from './navigation-pending.module.css';

// NodeNext 将 Next.js 的 CommonJS 入口推断为模块对象，实际默认导出是链接组件。
const Link = NextLink as unknown as typeof NextLink.default;

/** 只在 Next 确认链接正在导航时显示反馈，不改变链接名称或当前页语义。 */
function PendingIndicator(): ReactElement | null {
  const { pending } = useLinkStatus();
  return pending ? <span className={styles.pending} data-navigation-pending hidden /> : null;
}

/** 站内链接统一等待反馈，保留原生链接语义和调用处的预取策略。 */
export function NavigationLink({
  className,
  children,
  ...props
}: ComponentProps<typeof Link>): ReactElement {
  return (
    <Link
      prefetch={false}
      {...props}
      className={[className, styles.link].filter(Boolean).join(' ')}
    >
      {children}
      <PendingIndicator />
    </Link>
  );
}
