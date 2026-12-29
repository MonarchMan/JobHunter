import type { ReactElement } from 'react';
import { renderSection } from '../components/layout/render-section.js';
import { SectionLoading } from '../components/layout/section-loading.js';
import { InterviewSectionNav } from './interview-section-nav.js';

/** 仅面经读取跨过当前事件循环时才显示分区占位，保留切换入口。 */
export function renderInterviewSection(content: Promise<ReactElement>): Promise<ReactElement> {
  return renderSection(
    content,
    <main id="main-content" tabIndex={-1}>
      <InterviewSectionNav />
      <SectionLoading label="正在加载面试准备" />
    </main>,
  );
}
