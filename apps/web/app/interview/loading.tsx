import type { ReactElement } from 'react';
import { SectionLoading } from '../components/layout/section-loading.js';
import { InterviewSectionNav } from './interview-section-nav.js';

/** 各面试分区先提供可继续切换的页签，再加载目标内容。 */
export default function Loading(): ReactElement {
  return (
    <main id="main-content" tabIndex={-1}>
      <InterviewSectionNav />
      <SectionLoading label="正在加载面试准备" />
    </main>
  );
}
