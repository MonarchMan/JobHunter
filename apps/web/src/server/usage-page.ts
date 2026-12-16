import type { UsageReport, UsageTotals } from '@jobhunter/common/usage';
import { getWebContainer } from './container.js';
import { firstSearchParameter, type SearchParameterSource } from './job-query.js';

/** 用量图、表和今日摘要共用一次查询，只把图表使用的桶字段发给浏览器。 */
export async function readUsagePage(
  parameters: SearchParameterSource,
  currency: 'USD' | 'CNY',
): Promise<UsageSnapshot> {
  const container = await getWebContainer();
  const search = new URLSearchParams({ currency });
  for (const key of [
    'range',
    'model',
    'usageStatus',
    'provider',
    'statusCode',
    'usagePage',
    'bucket',
  ]) {
    const value = firstSearchParameter(parameters, key);
    if (value) search.set(key, value);
  }
  const revision = container.services.activity().revision;
  const {
    todayTotal,
    filters,
    total,
    interval,
    buckets,
    calls,
    providerModels,
    providerGroups,
    groups,
    logCount,
    statusCodes,
    usdToCnyRate,
    legacyRuns,
  } = container.services.usage.query({
    range: firstSearchParameter(parameters, 'range'),
    model: firstSearchParameter(parameters, 'model'),
    status: firstSearchParameter(parameters, 'usageStatus'),
    provider: firstSearchParameter(parameters, 'provider'),
    statusCode: firstSearchParameter(parameters, 'statusCode'),
    currency,
    page: firstSearchParameter(parameters, 'usagePage'),
    bucket: firstSearchParameter(parameters, 'bucket'),
  });
  return {
    revision,
    search: search.toString(),
    at: Date.now(),
    todayTotal,
    report: {
      filters,
      total,
      interval,
      calls,
      providerModels,
      providerGroups,
      groups,
      logCount,
      statusCodes,
      usdToCnyRate,
      legacyRuns,
      buckets: buckets.map(
        ({ at, total: { tokens, requests, cost, cacheRead, cacheInput, unknownTokens } }) => ({
          at,
          total: { tokens, requests, cost, cacheRead, cacheInput, unknownTokens },
        }),
      ),
    },
  };
}
/** 按筛选集缓存用量，不缓存模型请求正文。 */
export interface UsageSnapshot {
  revision: string;
  search: string;
  at: number;
  todayTotal: UsageTotals;
  report: Pick<
    UsageReport,
    | 'filters'
    | 'total'
    | 'interval'
    | 'calls'
    | 'providerModels'
    | 'providerGroups'
    | 'groups'
    | 'logCount'
    | 'statusCodes'
    | 'usdToCnyRate'
    | 'legacyRuns'
  > & {
    buckets: {
      at: number;
      total: Pick<
        UsageTotals,
        'tokens' | 'requests' | 'cost' | 'cacheRead' | 'cacheInput' | 'unknownTokens'
      >;
    }[];
  };
}
