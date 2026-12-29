import { ExperienceResearchNotFoundError } from '@jobhunter/user/interview';
import { webExecuteExperienceResearchSchema } from '@jobhunter/user/contracts/research-web';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation.js';
import type { ReactElement } from 'react';
import { getWebContainer } from '../../../../src/server/container.js';
import { isDevelopmentPlaceholder } from '../../../../src/server/dev-route-placeholder.js';
import { PageHeader } from '../../../components/layout/page-header.js';
import { ContextReturnLink } from '../../../components/layout/context-navigation.js';
import { InterviewSectionNav } from '../../interview-section-nav.js';
import { renderInterviewSection } from '../../section-loading.js';
import { ResearchWorkbench, type ResearchTaskView } from './research-workbench.js';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '网友面经研究' };
/** 交接材料不包含简历或项目目录，外部 Agent 返回符合 Schema 的公开来源研究包。 */
export default async function ResearchDetailPage({
  params,
}: Readonly<{ params: Promise<{ readonly id: string }> }>): Promise<ReactElement | null> {
  const { id } = await params;
  if (isDevelopmentPlaceholder(id)) return null;
  return renderInterviewSection(renderWorkbench(id));
}

/** 按研究编号读取工作区及其当前任务。 */
async function renderWorkbench(id: string): Promise<ReactElement> {
  const container = await getWebContainer();
  try {
    const detail = container.services.research.get(id);
    const task = detail.request.currentTaskId
      ? container.services.tasks.get(detail.request.currentTaskId)
      : null;
    // 刷新时只回传任务中通过白名单校验的执行方式，避免暴露其余载荷。
    const executor = webExecuteExperienceResearchSchema
      .pick({ executorKey: true })
      .strip()
      .safeParse(task?.payload);
    const taskView: ResearchTaskView | null = task
      ? {
          id: task.id,
          status: task.status,
          executorKey: executor.success ? executor.data.executorKey : null,
          errorCategory: task.errorCategory,
        }
      : null;
    return (
      <main id="main-content" tabIndex={-1}>
        <PageHeader title={detail.request.brief.targetRoles.join(' / ')}>
          <ContextReturnLink fallback="/interview/research" className="button-secondary">
            返回研究列表
          </ContextReturnLink>
        </PageHeader>
        <InterviewSectionNav />
        <ResearchWorkbench detail={detail} task={taskView} />
      </main>
    );
  } catch (error) {
    if (error instanceof ExperienceResearchNotFoundError || error instanceof TypeError) notFound();
    throw error;
  }
}
