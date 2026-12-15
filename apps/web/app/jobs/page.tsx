import type { ReactElement } from 'react';
import { getWebQueries } from '../../src/server/web-queries.js';
import { EmptyStateIcon } from '../components/empty-state-icon.js';
import { NavigationLink } from '../components/layout/navigation-pending.js';
import { listPageSize } from '../../src/server/job-query.js';
import { canonicalJobSubfamilies } from '@jobhunter/recruitment/domain';
import type { Metadata } from 'next';
import { JobsPagination } from './jobs-pagination.js';
import { JobsRefresh } from './jobs-refresh.js';
import { PageHeader } from '../components/layout/page-header.js';
import { renderSection } from '../components/layout/render-section.js';
import { SectionLoading } from '../components/layout/section-loading.js';
import { JobsTable } from './jobs-table.js';
import { browserTestRenderDelay } from '../../src/server/browser-test-render-delay.js';
import {
  firstSearchParameter,
  pageHref,
  parseWebJobQuery,
  type SearchParameterSource,
} from '../../src/server/job-query.js';
import styles from './page.module.css';
import { JobsFilterMemory } from './jobs-filter-memory.js';
import { JobSourceFilter } from './job-source-filter.js';
import { JobsFilters } from './jobs-filters.js';
import { DataTableLoading } from '../components/lists/data-table-loading.js';
import { TableLink, TableRequestScope } from '../components/lists/table-request.js';

export const dynamic = 'force-dynamic';
// 快速往返复用相同筛选 URL；“刷新职位”仍绕过客户端快照。
export const unstable_dynamicStaleTime = 5;
export const metadata: Metadata = { title: '职位' };

const jobDateFormatter = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai' });

interface JobsPageProperties {
  readonly searchParams: Promise<SearchParameterSource>;
}

function fieldValue(source: SearchParameterSource, name: string): string {
  return firstSearchParameter(source, name) ?? '';
}

/** 先解析路由参数，仅在职位读取仍未完成时展示标题与加载提示。 */
export default async function JobsPage({
  searchParams,
}: JobsPageProperties): Promise<ReactElement> {
  return renderSection(
    renderJobs(await searchParams),
    <main id="main-content" tabIndex={-1}>
      <PageHeader title="职位列表" />
      <SectionLoading label="正在加载职位列表" />
    </main>,
  );
}

/** 将同一份筛选与结果快照交给列表。 */
async function renderJobs(parameters: SearchParameterSource): Promise<ReactElement> {
  await browserTestRenderDelay('jobs');
  const hasFilters =
    ['q', 'company', 'location', 'subfamily', 'status', 'sort', 'minScore', 'profile'].some(
      (name) => Boolean(firstSearchParameter(parameters, name)),
    ) || Boolean(firstSearchParameter(parameters, 'category'));
  const queries = await getWebQueries();
  const jobListPreferences = queries.settings.get().jobListPreferences;
  const effectiveParameters =
    firstSearchParameter(parameters, 'sort') ||
    firstSearchParameter(parameters, 'source') === 'platform'
      ? parameters
      : { ...parameters, sort: jobListPreferences.defaultSort };
  const profiles = queries.webProfiles.list();
  const defaultProfileId = profiles[0]?.currentVersionId;
  const query = parseWebJobQuery(
    firstSearchParameter(parameters, 'profile') || !defaultProfileId
      ? effectiveParameters
      : { ...effectiveParameters, profile: defaultProfileId },
  );
  // 1、平台沿用当前页公司；官网只读取名称，不为筛选栏加载来源历史与调度。
  const companies = query.sourceKind === 'platform' ? [] : queries.webSources.companyNames();
  const page = queries.webJobs.list({
    ...query,
    limit: listPageSize(parameters),
    pageSize: listPageSize(parameters),
  });
  // 1、普通筛选的清除和空状态恢复保持平台范围，不能隐式跳到另一个平台。
  const scope = new URLSearchParams();
  if (query.sourceKind === 'platform') {
    scope.set('source', 'platform');
    if (query.providerKey) scope.set('provider', query.providerKey);
  }
  const clearHref = scope.size ? `/jobs?${scope.toString()}` : '/jobs';
  const sourcesHref =
    query.sourceKind === 'platform'
      ? `/sources?channel=platform${query.providerKey ? `&provider=${query.providerKey}` : ''}`
      : '/sources';
  const pagination = (
    <JobsPagination
      total={page.page.total}
      pageSize={page.page.pageSize}
      currentPage={page.page.current}
      totalPages={page.page.totalPages}
      firstHref={`/jobs${pageHref(parameters, 'page', 1)}`}
    />
  );
  return (
    <TableRequestScope>
      <main id="main-content" tabIndex={-1}>
        <JobsFilterMemory enabled={jobListPreferences.rememberFilters} />
        <PageHeader title="职位列表">
          <div data-job-source-switcher>
            <JobSourceFilter field="source" value={query.sourceKind} />
          </div>
        </PageHeader>
        <JobsFilters
          open={hasFilters}
          formKey={JSON.stringify(Object.entries(parameters).filter(([name]) => name !== 'page'))}
          source={query.sourceKind}
          provider={query.providerKey ?? ''}
          values={{
            ...Object.fromEntries(
              ['subfamily', 'status', 'company', 'q', 'location', 'minScore'].map((name) => [
                name,
                fieldValue(parameters, name),
              ]),
            ),
            category: query.recruitmentCategory,
            sort: query.sort,
            direction: query.direction ?? 'desc',
            profile: fieldValue(parameters, 'profile') || (defaultProfileId ?? ''),
          }}
          profiles={profiles
            .filter((profile) => profile.currentVersionId !== null)
            .map((profile) => ({ value: profile.currentVersionId ?? '', label: profile.name }))}
          subfamilies={canonicalJobSubfamilies}
          companies={
            query.sourceKind === 'platform' ? page.items.map((job) => job.companyName) : companies
          }
          clearHref={clearHref}
        />
        <div className={styles.resultToolbar}>
          <p className={styles.resultSummary} aria-live="polite">
            当前类别：
            {query.recruitmentCategory === 'all'
              ? '全部'
              : query.recruitmentCategory === 'campus'
                ? '校招'
                : query.recruitmentCategory === 'social'
                  ? '社招'
                  : '实习'}{' '}
            · 共 {page.page.total} 个职位
          </p>
          <div className={styles.resultActions}>
            {query.sourceKind === 'platform' && (
              <JobSourceFilter field="provider" value={query.providerKey ?? ''} />
            )}
            <JobsRefresh />
          </div>
        </div>
        {page.items.length === 0 ? (
          <DataTableLoading>
            <section
              data-table-empty
              className="empty-state page-empty-state"
              aria-labelledby="jobs-empty-title"
            >
              <EmptyStateIcon name="search" />
              <h2 id="jobs-empty-title">没有符合条件的职位</h2>
              <p>
                {query.sourceKind === 'platform'
                  ? '尝试减少筛选条件，或前往招聘来源获取职位。'
                  : '尝试减少筛选条件，或先同步官网来源。'}
              </p>
              <div className="inline-actions">
                <TableLink className="button-secondary" href={clearHref}>
                  清除筛选
                </TableLink>
                <NavigationLink className="button-primary" href={sourcesHref}>
                  管理招聘来源
                </NavigationLink>
              </div>
            </section>
            {pagination}
          </DataTableLoading>
        ) : (
          <JobsTable
            pagination={pagination}
            jobs={page.items.map((job) => {
              // 列表日期仅随查询结果变化。服务端生成上海日期，原时间戳保留给 time 元素。
              const date = query.sort === 'updated_desc' ? job.updatedAt : job.publishedAt;
              return {
                id: job.id,
                title: job.title,
                companyName: job.companyName,
                department: job.department ?? job.jobSubfamily,
                location: job.locations.join('、') || '地点未注明',
                status: job.status,
                score: job.score,
                detailUrl: job.detailUrl,
                applyUrl: job.applyUrl,
                date,
                dateText: date === null ? '未提供' : jobDateFormatter.format(new Date(date)),
              };
            })}
            profileVersionId={query.profileVersionId}
            sort={query.sort}
            direction={query.direction ?? 'desc'}
          />
        )}
      </main>
    </TableRequestScope>
  );
}
