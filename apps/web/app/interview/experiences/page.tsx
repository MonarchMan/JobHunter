import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { getWebContainer } from '../../../src/server/container.js';
import { InterviewSectionNav } from '../interview-section-nav.js';
import { renderInterviewSection } from '../section-loading.js';
import { ExperienceIntake } from './experience-intake.js';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '历史面经' };
/** 导入和在线录入先生成草稿，经用户确认后才进入历史记录。 */
export default function ExperiencePage(): Promise<ReactElement> {
  return renderInterviewSection(renderIntake());
}

/** 一并提供当前模板和已保存的文档。 */
async function renderIntake(): Promise<ReactElement> {
  const service = (await getWebContainer()).services.experiences;
  return (
    <main id="main-content" tabIndex={-1}>
      <InterviewSectionNav />
      <ExperienceIntake template={service.template()} documents={service.list()} />
    </main>
  );
}
