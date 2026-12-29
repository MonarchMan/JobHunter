import type { Metadata } from 'next';
import { notFound } from 'next/navigation.js';
import type { ReactElement } from 'react';
import { ResumeTemplateNotFoundError } from '@jobhunter/user/profile/resume-template-service';
import { getWebContainer } from '../../../src/server/container.js';
import { isDevelopmentPlaceholder } from '../../../src/server/dev-route-placeholder.js';
import { ResumeStudio } from './resume-studio.js';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '简历制作' };

interface PageProperties {
  readonly params: Promise<{ readonly draftId: string }>;
}

/** 正常进入时以持久化草稿为准，开发预热只加载路由代码。 */
export default async function ResumeStudioPage({
  params,
}: PageProperties): Promise<ReactElement | null> {
  const { draftId } = await params;
  if (isDevelopmentPlaceholder(draftId)) return null;
  const container = await getWebContainer();
  try {
    const detail = await container.services.resumeTemplates.detail(draftId);
    return <ResumeStudio initial={detail} />;
  } catch (error) {
    if (error instanceof ResumeTemplateNotFoundError) notFound();
    throw error;
  }
}
