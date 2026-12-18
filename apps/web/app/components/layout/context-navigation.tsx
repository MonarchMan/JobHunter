'use client';

import type { ComponentProps, ReactElement } from 'react';
import { usePathname, useSearchParams } from 'next/navigation.js';
import { NavigationLink } from './navigation-pending.js';
import { safeReturnHref, withReturnHref } from '../../../src/shared/context-navigation.js';

/** 跨业务页保留当前已提交的筛选、页码以及可恢复的详情身份。 */
export function ContextLink({
  href,
  originParams,
  originHash,
  ...props
}: Omit<ComponentProps<typeof NavigationLink>, 'href'> & {
  href: string;
  originParams?: Readonly<Record<string, string>>;
  originHash?: string;
}): ReactElement {
  const pathname = usePathname();
  const search = useSearchParams();
  const origin = new URLSearchParams(search.toString());
  for (const [key, value] of Object.entries(originParams ?? {})) origin.set(key, value);
  const address =
    pathname +
    (origin.size ? `?${origin.toString()}` : '') +
    (originHash ? `#${encodeURIComponent(originHash)}` : '');
  return (
    <NavigationLink {...props} href={withReturnHref(href, address)} pendingUnderline={false} />
  );
}

/** 目标页仅在具有合法业务来源时显示显式返回入口。 */
export function ContextReturnLink({
  fallback,
  children,
  className = 'button-link',
}: { fallback?: string; children?: string; className?: string } = {}): ReactElement | null {
  const search = useSearchParams();
  const back = safeReturnHref(search.get('returnTo'));
  const href = back ?? fallback;
  if (!href) return null;
  return (
    <NavigationLink className={className} href={href} pendingUnderline={false}>
      {back ? '← 返回上一页' : (children ?? '← 返回列表')}
    </NavigationLink>
  );
}

/** 同一业务页的标签切换保留既有返回地址。 */
export function ContextTabLink({
  href,
  ...props
}: Omit<ComponentProps<typeof NavigationLink>, 'href'> & { href: string }): ReactElement {
  const search = useSearchParams();
  return <NavigationLink {...props} href={withReturnHref(href, search.get('returnTo'))} />;
}
