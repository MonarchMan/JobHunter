import { Fragment, Suspense, type ReactElement } from 'react';
import { renderSection } from './render-section.js';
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
  children: ReactElement | Promise<ReactElement>;
}>): ReactElement {
  const fallback = <SectionLoading label={loadingLabel} className={fallbackClassName} />;
  // 已经启动的读取可直接判断是否就绪，嵌套组件仍由 React 管理等待。
  if (children instanceof Promise) {
    return <Fragment key={viewKey}>{renderSection(children, fallback)}</Fragment>;
  }
  return (
    <Suspense key={viewKey} fallback={fallback}>
      {children}
    </Suspense>
  );
}
