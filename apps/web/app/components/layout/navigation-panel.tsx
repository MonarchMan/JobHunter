import { Suspense, type ReactElement, type ReactNode } from 'react';
import { SectionLoading } from './section-loading.js';

/** 分区身份改变才重置内容边界；页签与页面壳放在边界之外。 */
export function NavigationPanel({
  viewKey,
  loadingLabel,
  fallbackClassName,
  children,
}: Readonly<{
  viewKey: string;
  loadingLabel: string;
  fallbackClassName?: string | undefined;
  children: ReactNode;
}>): ReactElement {
  return (
    <Suspense
      key={viewKey}
      fallback={<SectionLoading label={loadingLabel} className={fallbackClassName} />}
    >
      {children}
    </Suspense>
  );
}
