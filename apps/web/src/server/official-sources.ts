import type { getWebContainer } from './container.js';
import { firstSearchParameter, type SearchParameterSource } from './job-query.js';
import { webPagination, type WebPagination } from '@jobhunter/common/web-contracts';
import type { WebSourceChannel, WebSourceSettings } from '@jobhunter/recruitment/contracts/web';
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
  settings: WebSourceSettings;
  sourcePage: WebPagination;
  pageRows: number;
  keyword: string;
  industries: ReturnType<typeof services.extensions.sourceIndustryFilter>['industries'];
  channelIds: readonly string[];
  search: string;
} {
  const { pageNumber, pageRows, pageSize, keyword, industryKeys, search } =
    readOfficialSourceParameters({
      get: (name) => firstSearchParameter(parameters, name) ?? null,
    });
  const { industries, channelIds: industryChannelIds } =
    services.extensions.sourceIndustryFilter(industryKeys);
  const sourcePage = webPagination(
    keyword || industryChannelIds !== undefined
      ? services.webSources.countVisibleCompanies(keyword, industryChannelIds)
      : total,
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
    industryChannelIds,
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
    settings: services.webSources.settingsFor([...companies.values()].flat()),
    sourcePage,
    pageRows,
    keyword,
    industries,
    channelIds: sourcePage.total
      ? services.webSources.listSyncableChannelIds(keyword, industryChannelIds)
      : [],
    search,
  };
}
