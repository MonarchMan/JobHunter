import { isPlatformProviderKey } from '@jobhunter/recruitment/contracts/platform';
import { listPageSize } from '../../src/server/job-query.js';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { NavigationLink } from '../components/layout/navigation-pending.js';
import { getWebContainer } from '../../src/server/container.js';
import { firstSearchParameter, type SearchParameterSource } from '../../src/server/job-query.js';
import { SourceTabs, type SourceChannel } from './source-tabs.js';
import { Pagination } from '../components/lists/pagination.js';
import { webPagination } from '@jobhunter/common/web-contracts';
import type { WebSourceChannel } from '@jobhunter/recruitment/contracts/web';
import { CompanySourceCard } from './company-source-card.js';
import { SourceChannelSyncAction } from './source-actions.js';
import styles from './page.module.css';
import { PlatformBrowser } from './platform-browser.js';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '招聘来源' };

interface SourcesPageProperties {
  readonly searchParams: Promise<SearchParameterSource>;
}
/** 来源操作只创建后台任务，页面请求不执行采集或健康检查。 */
export default async function SourcesPage({
  searchParams,
}: SourcesPageProperties): Promise<ReactElement> {
  const parameters = await searchParams;
  const selectedProvider = firstSearchParameter(parameters, 'provider');
  const channel: SourceChannel =
    firstSearchParameter(parameters, 'channel') === 'platform' ? 'platform' : 'official';
  const requestedPage = Number(firstSearchParameter(parameters, 'page') ?? '1');
  const pageNumber = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const container = await getWebContainer();
  const enabledProviders = container.services.extensions.enabledPlatforms();
  // 旧链接不能恢复已停用的平台面板，回退到清单中的首个可用平台。
  const provider =
    isPlatformProviderKey(selectedProvider) && enabledProviders.includes(selectedProvider)
      ? selectedProvider
      : enabledProviders[0];
  const sourceChannels = container.services.webSources.listChannels();
  const syncReady = container.services.sources.isSyncReady();
  const activeSyncChannel = container.services.settings.get().sourceSync.channel;
  const companies = Array.from(
    sourceChannels.reduce((groups, sourceChannel) => {
      const existing = groups.get(sourceChannel.companyId) ?? [];
      groups.set(sourceChannel.companyId, [...existing, sourceChannel]);
      return groups;
    }, new Map<string, WebSourceChannel[]>()),
    ([companyId, channels]) => ({ companyId, channels }),
  );
  const sourcePage = webPagination(
    companies.length,
    pageNumber,
    listPageSize(parameters, 'pageSize', 10),
  );
  const officialCompanies =
    channel === 'official'
      ? companies.slice(
          (sourcePage.current - 1) * sourcePage.pageSize,
          sourcePage.current * sourcePage.pageSize,
        )
      : [];
  return (
    <main id="main-content" tabIndex={-1}>
      <div className={styles.toolbar} data-source-toolbar>
        <SourceTabs
          active={channel}
          officialCount={companies.length}
          platformCount={enabledProviders.length}
        />
        {channel === 'official' && sourceChannels.length > 0 ? (
          <SourceChannelSyncAction
            channels={sourceChannels}
            contextLabel="全部官网来源"
            actionLabel="全部同步"
            syncReady={syncReady}
          />
        ) : null}
      </div>
      {channel === 'official' && !syncReady ? (
        <section
          id="source-sync-prerequisite"
          className={styles.prerequisite}
          aria-labelledby="source-sync-prerequisite-title"
        >
          <div>
            <h2 id="source-sync-prerequisite-title">确认目标岗位后再同步</h2>
            <p>请先在个人资料中填写并保存目标岗位，系统确认职位大类后才会开始同步。</p>
          </div>
          <NavigationLink className="button-primary" href="/my?tab=profile#resume-intention">
            去确认目标岗位
          </NavigationLink>
        </section>
      ) : null}
      {channel === 'platform' ? (
        provider ? (
          <div className={styles.platformLayout}>
            <PlatformBrowser
              key={provider}
              provider={provider}
              enabledProviders={enabledProviders}
              initial={container.services[provider].snapshot()}
            />
          </div>
        ) : (
          <section className="empty-state page-empty-state" aria-labelledby="platform-empty-title">
            <h2 id="platform-empty-title">统一招聘平台不可用</h2>
            <NavigationLink className="button-primary" href="/extensions">
              去启用平台插件
            </NavigationLink>
          </section>
        )
      ) : officialCompanies.length === 0 ? (
        <section className="empty-state page-empty-state" aria-labelledby="sources-empty-title">
          <span className="empty-state-icon" aria-hidden="true">
            ◌
          </span>
          <h2 id="sources-empty-title">还没有招聘来源</h2>
          <p>先用 CLI 初始化或导入招聘来源，回来后就能在这里管理同步和健康检查。</p>
          <NavigationLink className="button-primary" href="/">
            返回工作台
          </NavigationLink>
        </section>
      ) : (
        <>
          <div className={styles.list} data-source-list>
            {officialCompanies.map((company) => (
              <CompanySourceCard
                key={company.companyId}
                channels={company.channels}
                syncReady={syncReady}
                activeSyncChannel={activeSyncChannel}
              />
            ))}
          </div>
          <Pagination
            total={sourcePage.total}
            pageSize={sourcePage.pageSize}
            currentPage={sourcePage.current}
            totalPages={sourcePage.totalPages}
            label="招聘来源分页"
            createHref={(page) =>
              `/sources?${new URLSearchParams({ page: String(page), pageSize: String(sourcePage.pageSize) }).toString()}`
            }
          />
        </>
      )}
    </main>
  );
}
