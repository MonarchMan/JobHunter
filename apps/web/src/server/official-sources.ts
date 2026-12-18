import type { getWebContainer } from './container.js';
import { firstSearchParameter, type SearchParameterSource } from './job-query.js';
import { webPagination, type WebPagination } from '@jobhunter/common/web-contracts';
import type { WebSourceChannel } from '@jobhunter/recruitment/contracts/web';
import { readOfficialSourceParameters } from '../shared/official-source-pagination.js';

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
  keyword: string;
  channelIds: readonly string[];
  search: string;
} {
  const { pageNumber, pageRows, pageSize, keyword, search } = readOfficialSourceParameters({
    get: (name) => firstSearchParameter(parameters, name) ?? null,
  });
  const sourcePage = webPagination(
    keyword ? services.webSources.countVisibleCompanies(keyword) : total,
    pageNumber,
    pageSize,
  );
  const syncReady = services.sources.isSyncReady();
  const activeSyncChannel = services.sources.activeChannel();
  const companies = new Map<string, WebSourceChannel[]>();
  for (const channel of services.webSources.listCompanyChannels(
    (sourcePage.current - 1) * sourcePage.pageSize,
    sourcePage.pageSize,
    keyword,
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
    keyword,
    channelIds: total ? services.webSources.listSyncableChannelIds() : [],
    search,
  };
}
