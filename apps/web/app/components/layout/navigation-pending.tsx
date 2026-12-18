'use client';

import NextLink, { useLinkStatus } from 'next/link.js';
import { flushSync } from 'react-dom';
import { useRef, useState, type ComponentProps, type ReactElement } from 'react';
import styles from './navigation-pending.module.css';

// NodeNext 将 Next.js 的 CommonJS 入口推断为模块对象，实际默认导出是链接组件。
const Link = NextLink as unknown as typeof NextLink.default;
type LinkProps = ComponentProps<typeof Link>;
type NavigationPrefetch = LinkProps['prefetch'] | 'intent';
type NavigationLinkProps = Omit<LinkProps, 'prefetch'> & {
  readonly prefetch?: NavigationPrefetch;
  /** 记录详情与表格控件可关闭等待下划线，继续保留实际导航状态。 */
  readonly pendingUnderline?: boolean;
};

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
  pendingUnderline = true,
  ...props
}: NavigationLinkProps): ReactElement {
  const [intentHref, setIntentHref] = useState<LinkProps['href'] | null>(null);
  const warmedIntentHrefRef = useRef<LinkProps['href'] | null>(null);
  /** 记录用户意图；开发环境同时预热目标路由，生产环境交给 Link 预取。 */
  const markIntent = (): void => {
    // 1、pointerenter 与 mouseenter 可能处于同一浏览器任务，同步提交后
    //    Next Link 才能在后续内置事件里看到已开启的预取策略。
    flushSync(() => {
      setIntentHref(props.href);
    });
    if (prefetch !== 'intent' || warmedIntentHrefRef.current === props.href) return;
    warmedIntentHrefRef.current = props.href;
    // 2、Next 16 开发环境禁用 Link 预取以避免误编译；这里用轻量 RSC 请求
    //    只预热被明确指向的路由，避免首屏批量编译整个菜单。
    if (process.env.NODE_ENV !== 'development' || typeof props.href !== 'string') return;
    const warmUrl = new URL(props.href, window.location.href);
    warmUrl.searchParams.set('_rsc', '');
    void fetch(warmUrl, { headers: { RSC: '1' } }).catch(() => undefined);
  };
  // intent 表示悬停或聚焦后主动完整预取；null 保留 Next 默认的按需预热策略。
  const intentEvents: Pick<
    LinkProps,
    'onPointerEnter' | 'onFocus' | 'onMouseEnter' | 'onTouchStart'
  > =
    prefetch === null || prefetch === 'intent'
      ? {
          onPointerEnter(event) {
            props.onPointerEnter?.(event);
            if (event.defaultPrevented) return;
            markIntent();
          },
          onMouseEnter(event) {
            props.onMouseEnter?.(event);
            if (!event.defaultPrevented) markIntent();
          },
          onTouchStart(event) {
            props.onTouchStart?.(event);
            if (!event.defaultPrevented) markIntent();
          },
          onFocus(event) {
            props.onFocus?.(event);
            if (event.defaultPrevented) return;
            markIntent();
          },
        }
      : {};
  return (
    <Link
      {...props}
      {...intentEvents}
      prefetch={
        prefetch === 'intent'
          ? intentHref === props.href
          : prefetch === null && intentHref !== props.href
            ? false
            : prefetch
      }
      className={[className, pendingUnderline && styles.link].filter(Boolean).join(' ')}
    >
      {children}
      <PendingIndicator />
    </Link>
  );
}
