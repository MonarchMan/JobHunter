import type { ReactElement } from 'react';
import type { SearchParameterSource } from '../../../src/server/job-query.js';
import { readJobsPage } from '../../../src/server/job-list-page.js';
import { browserTestRenderDelay } from '../../../src/server/browser-test-render-delay.js';
import { PageHeader } from '../../components/layout/page-header.js';
import { renderSection } from '../../components/layout/render-section.js';
import { SectionLoading } from '../../components/layout/section-loading.js';
import { JobsView } from '../../jobs/jobs-view.js';

export const dynamic = 'force-dynamic';
export const unstable_dynamicStaleTime = 5;

async function results(parameters: SearchParameterSource): Promise<ReactElement> {
  await browserTestRenderDelay('jobs');
  return <JobsView initial={await readJobsPage(parameters)} />;
}

/** 首次访问保留可直接操作的服务端列表，页面内查询复用同一份展示投影。 */
export default async function JobListSlot({
  searchParams,
}: {
  searchParams: Promise<SearchParameterSource>;
}): Promise<ReactElement> {
  return renderSection(
    results(await searchParams),
    <main id="main-content" tabIndex={-1}>
      <PageHeader title="职位列表" />
      <SectionLoading label="正在加载职位列表" />
    </main>,
  );
}
