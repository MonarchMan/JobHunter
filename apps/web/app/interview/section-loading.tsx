import type { ReactElement } from 'react';
import { SectionLoading } from '../components/layout/section-loading.js';
import { InterviewSectionNav } from './interview-section-nav.js';

/** 仅供面经子路由使用。对话区随首屏直接显示，不等待流式加载占位被替换。 */
export default function Loading(): ReactElement {
  return (
    <main id="main-content" tabIndex={-1}>
      <InterviewSectionNav />
      <SectionLoading label="正在加载面试准备" />
    </main>
  );
}
