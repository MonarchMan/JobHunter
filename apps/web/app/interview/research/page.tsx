import { webCommunityExperienceFilterSchema } from '@jobhunter/user/contracts/research-web';
import { maximumResearchQuestionsPerSource } from '@jobhunter/user/domain';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { getWebContainer } from '../../../src/server/container.js';
import { firstSearchParameter, type SearchParameterSource } from '../../../src/server/job-query.js';
import { ContextReturnLink } from '../../components/layout/context-navigation.js';
import { InterviewSectionNav } from '../interview-section-nav.js';
import { ResearchIndex } from './research-index.js';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '网友面经' };

function facetValues(values: readonly (string | null)[]): readonly string[] {
  return [...new Set(values.filter((value): value is string => value !== null))].sort(
    (left, right) => left.localeCompare(right, 'zh-CN'),
  );
}
/** 公开调研结果须逐条核对来源，只有接受的候选才进入网友面经。 */
export default async function ResearchPage({
  searchParams,
}: Readonly<{ searchParams: Promise<SearchParameterSource> }>): Promise<ReactElement> {
  const parameters = await searchParams;
  const filterResult = webCommunityExperienceFilterSchema.safeParse({
    ...(firstSearchParameter(parameters, 'company')
      ? { company: firstSearchParameter(parameters, 'company') }
      : {}),
    ...(firstSearchParameter(parameters, 'role')
      ? { role: firstSearchParameter(parameters, 'role') }
      : {}),
    ...(firstSearchParameter(parameters, 'stage')
      ? { stage: firstSearchParameter(parameters, 'stage') }
      : {}),
  });
  const acceptedFilter = filterResult.success ? filterResult.data : {};
  const service = (await getWebContainer()).services.research;
  const allAccepted = service.listAccepted();
  return (
    <main id="main-content" tabIndex={-1}>
      <ContextReturnLink />
      <InterviewSectionNav />
      <ResearchIndex
        maximumQuestionsPerSource={maximumResearchQuestionsPerSource}
        requests={service.listRequests()}
        accepted={service.listAccepted(acceptedFilter)}
        acceptedFilter={acceptedFilter}
        returnTo={firstSearchParameter(parameters, 'returnTo')}
        acceptedTotal={allAccepted.length}
        acceptedFacets={{
          companies: facetValues([
            ...allAccepted.map(({ experience }) => experience.company),
            acceptedFilter.company ?? null,
          ]),
          roles: facetValues([
            ...allAccepted.map(({ experience }) => experience.role),
            acceptedFilter.role ?? null,
          ]),
          stages: facetValues(allAccepted.map(({ experience }) => experience.stage)),
        }}
      />
    </main>
  );
}
