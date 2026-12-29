import { ExperienceDocumentNotFoundError } from '@jobhunter/user/interview';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation.js';
import type { ReactElement } from 'react';
import { getWebContainer } from '../../../../src/server/container.js';
import { isDevelopmentPlaceholder } from '../../../../src/server/dev-route-placeholder.js';
import { PageHeader } from '../../../components/layout/page-header.js';
import { NavigationLink } from '../../../components/layout/navigation-pending.js';
import { ExperienceReview } from './experience-review.js';
import { renderInterviewSection } from '../../section-loading.js';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '面经校对' };

/** 面经校对页只等待选中的文档。 */
export default async function ExperienceDetailPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>): Promise<ReactElement | null> {
  const { id } = await params;
  if (isDevelopmentPlaceholder(id)) return null;
  return renderInterviewSection(renderReview(id));
}

/** 根据文档编号加载校对内容，缺失文档沿用路由的未找到状态。 */
async function renderReview(id: string): Promise<ReactElement> {
  try {
    const detail = (await getWebContainer()).services.experiences.get(id);
    const first = detail.experiences[0];
    return (
      <main id="main-content" tabIndex={-1}>
        <PageHeader title={`${first?.company ?? '公司待补充'} · ${first?.role ?? '岗位待补充'}`}>
          <div>
            <NavigationLink className="button-secondary" href="/interview/experiences">
              返回历史面经
            </NavigationLink>
          </div>
        </PageHeader>
        <ExperienceReview detail={detail} />
      </main>
    );
  } catch (error) {
    if (error instanceof ExperienceDocumentNotFoundError || error instanceof TypeError) notFound();
    throw error;
  }
}
