import type { JobsPageData } from '../shared/jobs-list.js';
import { canonicalJobSubfamilies } from '@jobhunter/recruitment/domain';
import { getWebQueries } from './web-queries.js';
import {
  firstSearchParameter,
  listPageSize,
  pageHref,
  parseWebJobQuery,
  type SearchParameterSource,
} from './job-query.js';

const jobDateFormatter = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai' });

function fieldValue(source: SearchParameterSource, name: string): string {
  return firstSearchParameter(source, name) ?? '';
}

/** URL 首次进入与列表局部查询共享默认画像、排序、平台范围和展示字段。 */
export async function readJobsPage(parameters: SearchParameterSource): Promise<JobsPageData> {
  const queries = await getWebQueries();
  const jobListPreferences = queries.settings.get().jobListPreferences;
  const effectiveParameters =
    firstSearchParameter(parameters, 'sort') ||
    firstSearchParameter(parameters, 'source') === 'platform'
      ? parameters
      : { ...parameters, sort: jobListPreferences.defaultSort };
  const profiles = queries.webProfiles.list();
  const defaultProfileId = profiles[0]?.currentVersionId;
  const parsedQuery = parseWebJobQuery(
    firstSearchParameter(parameters, 'profile') || !defaultProfileId
      ? effectiveParameters
      : { ...effectiveParameters, profile: defaultProfileId },
  );
  const subfamilies =
    parsedQuery.sourceKind === 'platform'
      ? canonicalJobSubfamilies
      : queries.extensions.enabledJobSubfamilies();
  const allowedSubfamilies = new Set(subfamilies);
  const selectedSubfamilies = parsedQuery.jobSubfamilies?.filter((item) =>
    allowedSubfamilies.has(item),
  );
  // 1、旧链接中的失效类别不再进入查询；只清理筛选投影，不改写全局职位分类。
  const { jobSubfamilies: _requestedSubfamilies, ...queryWithoutSubfamilies } = parsedQuery;
  const query =
    parsedQuery.sourceKind === 'official' &&
    selectedSubfamilies?.length !== parsedQuery.jobSubfamilies?.length
      ? {
          ...queryWithoutSubfamilies,
          ...(selectedSubfamilies?.length ? { jobSubfamilies: selectedSubfamilies } : {}),
        }
      : parsedQuery;
  // 2、平台沿用当前页公司；官网只读取名称，不为筛选栏加载来源历史与调度。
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
  const returnTo = firstSearchParameter(parameters, 'returnTo');
  if (returnTo) scope.set('returnTo', returnTo);
  const clearHref = scope.size ? `/jobs?${scope.toString()}` : '/jobs';
  const sourcesHref =
    query.sourceKind === 'platform'
      ? `/sources?channel=platform${query.providerKey ? `&provider=${query.providerKey}` : ''}`
      : '/sources';

  const url = new URLSearchParams();
  for (const name of Object.keys(parameters)) {
    if (name === 'extension') continue;
    const value = fieldValue(parameters, name);
    if (value) url.set(name, value);
  }
  if (firstSearchParameter(parameters, 'subfamily')) {
    if (query.jobSubfamilies?.length) url.set('subfamily', query.jobSubfamilies.join(','));
    else url.delete('subfamily');
  }
  url.sort();
  const hasFilters =
    [
      'q',
      'company',
      'location',
      'subfamily',
      'status',
      'sort',
      'minScore',
      'profile',
      'sourceSlug',
      'taskId',
    ].some((name) => Boolean(url.get(name))) || Boolean(url.get('category'));
  return {
    search: url.toString(),
    generatedAt: Date.now(),
    hasFilters,
    clearHref,
    sourcesHref,
    remember: jobListPreferences.rememberFilters,
    formKey: JSON.stringify([
      pageHref(Object.fromEntries(url), 'page', 1),
      query.sort,
      query.direction,
      query.profileVersionId,
    ]),
    values: {
      ...Object.fromEntries(
        [
          'subfamily',
          'status',
          'company',
          'q',
          'location',
          'minScore',
          'sourceSlug',
          'taskId',
          'returnTo',
        ].map((name) => [name, fieldValue(parameters, name)]),
      ),
      subfamily: query.jobSubfamilies?.join(',') ?? '',
      category: query.recruitmentCategory,
      sort: query.sort,
      direction: query.direction ?? 'desc',
      profile: fieldValue(parameters, 'profile') || (defaultProfileId ?? ''),
    },
    profiles: profiles
      .filter((profile) => profile.currentVersionId !== null)
      .map((profile) => ({ value: profile.currentVersionId ?? '', label: profile.name })),
    subfamilies,
    companies:
      query.sourceKind === 'platform' ? page.items.map((job) => job.companyName) : companies,
    query,
    page: page.page,
    rows: page.items.map((job) => {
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
        dateText: date === null ? '—' : jobDateFormatter.format(new Date(date)),
      };
    }),
  };
}
