import type { ReactElement } from 'react';
import { SectionLoading } from './components/layout/section-loading.js';

/** 没有专用加载页的路由共用此占位；主导航仍由根布局保留。 */
export default function Loading(): ReactElement {
  return (
    <main id="main-content" tabIndex={-1}>
      <SectionLoading label="正在加载页面" />
    </main>
  );
}
