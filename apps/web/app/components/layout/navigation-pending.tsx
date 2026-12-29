'use client';

import NextLink, { useLinkStatus } from 'next/link.js';
import type { ComponentProps, ReactElement } from 'react';
import styles from './navigation-pending.module.css';

// NodeNext 将 Next.js 的 CommonJS 入口推断为模块对象，实际默认导出是链接组件。
const Link = NextLink as unknown as typeof NextLink.default;
type LinkProps = ComponentProps<typeof Link>;
type NavigationLinkProps = LinkProps & {
  /** 记录详情与表格控件可关闭等待下划线，继续保留实际导航状态。 */
  readonly pendingUnderline?: boolean;
};

/** 只在 Next 确认链接正在导航时显示反馈，不改变链接名称或当前页语义。 */
function PendingIndicator(): ReactElement | null {
  const { pending } = useLinkStatus();
  return pending ? <span className={styles.pending} data-navigation-pending hidden /> : null;
}

/** 站内链接统一等待反馈，默认仅在点击时请求目标，避免悬停和导航重复加载动态页面。 */
export function NavigationLink({
  className,
  children,
  prefetch = false,
  pendingUnderline = true,
  ...props
}: NavigationLinkProps): ReactElement {
  return (
    <Link
      {...props}
      prefetch={prefetch}
      className={[className, pendingUnderline && styles.link].filter(Boolean).join(' ')}
    >
      {children}
      <PendingIndicator />
    </Link>
  );
}
