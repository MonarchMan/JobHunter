import { Fragment, type ReactElement } from 'react';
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
  children: Promise<ReactElement>;
}>): ReactElement {
  const fallback = <SectionLoading label={loadingLabel} className={fallbackClassName} />;
  return <Fragment key={viewKey}>{renderSection(children, fallback)}</Fragment>;
}
