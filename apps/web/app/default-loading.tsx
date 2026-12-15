import type { ReactElement } from 'react';
import { SectionLoading } from './components/layout/section-loading.js';

/** 各路由按需复用默认占位，避免在专用加载页外再包一层。 */
export default function Loading(): ReactElement {
  return (
    <main id="main-content" tabIndex={-1}>
      <SectionLoading label="正在加载页面" />
    </main>
  );
}
