import type { getWebContainer } from './container.js';
import { firstSearchParameter, type SearchParameterSource } from './job-query.js';
import { webPagination, type WebPagination } from '@jobhunter/common/web-contracts';
import type { WebSourceChannel } from '@jobhunter/recruitment/contracts/web';
import { pageSizes } from '../shared/page-size.js';
import {
  defaultSourceColumns,
  officialSourceSearch,
  sourcePageRowOptions,
} from '../shared/official-source-pagination.js';

/** 只装配本页公司的渠道和全量同步所需的 ID。 */
export function readOfficialSources(
  services: Awaited<ReturnType<typeof getWebContainer>>['services'],
  parameters: SearchParameterSource,
  total = services.webSources.countVisibleCompanies(),
): {
  total: number;
  syncReady: boolean;
  activeSyncChannel: WebSourceChannel['channel'];
  companies: [string, WebSourceChannel[]][];
  sourcePage: WebPagination;
  pageRows: number;
  channelIds: readonly string[];
  search: string;
} {
  const requestedPage = Number(firstSearchParameter(parameters, 'page') ?? '1');
  const pageNumber = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const requestedSize = Number(firstSearchParameter(parameters, 'pageSize'));
  const requestedRows = firstSearchParameter(parameters, 'pageRows');
  const gridRows = sourcePageRowOptions.find((rows) => rows === Number(requestedRows));
  // 旧条数链接保留原偏移，待浏览器测得实际列数后再按对应档位换算。
  const legacyIndex =
    requestedRows === undefined ? pageSizes.findIndex((size) => size === requestedSize) : -1;
  const pageRows = gridRows ?? sourcePageRowOptions[legacyIndex] ?? sourcePageRowOptions[0];
  const columns = requestedSize / pageRows;
  const validGrid =
    gridRows !== undefined && Number.isInteger(columns) && columns > 0 && columns <= 100;
  const pageSize = validGrid || legacyIndex >= 0 ? requestedSize : defaultSourceColumns * pageRows;
  const sourcePage = webPagination(total, pageNumber, pageSize);
  const syncReady = services.sources.isSyncReady();
  const activeSyncChannel = services.sources.activeChannel();
  const companies = new Map<string, WebSourceChannel[]>();
  for (const channel of services.webSources.listCompanyChannels(
    (sourcePage.current - 1) * sourcePage.pageSize,
    sourcePage.pageSize,
  )) {
    const channels = companies.get(channel.companyId) ?? [];
    channels.push(channel);
    companies.set(channel.companyId, channels);
  }

  return {
    total,
    syncReady,
    activeSyncChannel,
    companies: [...companies],
    sourcePage,
    pageRows,
    channelIds: total ? services.webSources.listSyncableChannelIds() : [],
    search: officialSourceSearch(pageNumber, pageSize, legacyIndex >= 0 ? undefined : pageRows),
  };
}
