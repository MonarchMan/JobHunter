import type { getWebContainer } from './container.js';
import { firstSearchParameter, listPageSize, type SearchParameterSource } from './job-query.js';
import { webPagination, type WebPagination } from '@jobhunter/common/web-contracts';
import type { WebSourceChannel } from '@jobhunter/recruitment/contracts/web';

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
  channelIds: readonly string[];
  search: string;
} {
  const requestedPage = Number(firstSearchParameter(parameters, 'page') ?? '1');
  const pageNumber = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const sourcePage = webPagination(total, pageNumber, listPageSize(parameters, 'pageSize', 10));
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

  const search = new URLSearchParams({
    page: String(pageNumber),
    pageSize: String(sourcePage.pageSize),
  }).toString();
  return {
    total,
    syncReady,
    activeSyncChannel,
    companies: [...companies],
    sourcePage,
    channelIds: total ? services.webSources.listSyncableChannelIds() : [],
    search,
  };
}
