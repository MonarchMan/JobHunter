'use client';

import NextLink, { useLinkStatus } from 'next/link.js';
import { useState, type ComponentProps, type ReactElement } from 'react';
import styles from './navigation-pending.module.css';

// NodeNext 将 Next.js 的 CommonJS 入口推断为模块对象，实际默认导出是链接组件。
const Link = NextLink as unknown as typeof NextLink.default;
type LinkProps = ComponentProps<typeof Link>;

/** 只在 Next 确认链接正在导航时显示反馈，不改变链接名称或当前页语义。 */
function PendingIndicator(): ReactElement | null {
  const { pending } = useLinkStatus();
  return pending ? <span className={styles.pending} data-navigation-pending hidden /> : null;
}

/** 站内链接统一等待反馈，保留原生链接语义和调用处的预取策略。 */
export function NavigationLink({
  className,
  children,
  prefetch = false,
  ...props
}: LinkProps): ReactElement {
  const [intentHref, setIntentHref] = useState<LinkProps['href'] | null>(null);
  // 菜单和页签原本允许自动预取；只在用户指向具体入口后预热，避免首屏同时请求整个菜单。
  const intentEvents: Pick<LinkProps, 'onPointerEnter' | 'onFocus'> =
    prefetch === null
      ? {
          onPointerEnter(event) {
            props.onPointerEnter?.(event);
            if (!event.defaultPrevented) setIntentHref(props.href);
          },
          onFocus(event) {
            props.onFocus?.(event);
            if (!event.defaultPrevented) setIntentHref(props.href);
          },
        }
      : {};
  return (
    <Link
      {...props}
      {...intentEvents}
      prefetch={prefetch === null && intentHref !== props.href ? false : prefetch}
      className={[className, styles.link].filter(Boolean).join(' ')}
    >
      {children}
      <PendingIndicator />
    </Link>
  );
}
