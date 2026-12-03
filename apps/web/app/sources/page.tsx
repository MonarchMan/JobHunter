import {
  isPlatformProviderKey,
  type PlatformProviderKey,
} from '@jobhunter/recruitment/contracts/platform';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { NavigationLink } from '../components/layout/navigation-pending.js';
import { NavigationPanel } from '../components/layout/navigation-panel.js';
import { getWebContainer } from '../../src/server/container.js';
import { browserTestRenderDelay } from '../../src/server/browser-test-render-delay.js';
import {
  firstSearchParameter,
  listPageSize,
  type SearchParameterSource,
} from '../../src/server/job-query.js';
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
type SourceServices = Awaited<ReturnType<typeof getWebContainer>>['services'];

/** 页签只等待目录计数；目标内容独立流式加载，页面请求不执行采集或健康检查。 */
export default async function SourcesPage({
  searchParams,
}: SourcesPageProperties): Promise<ReactElement> {
  const parameters = await searchParams;
  const selectedProvider = firstSearchParameter(parameters, 'provider');
  const channel: SourceChannel =
    firstSearchParameter(parameters, 'channel') === 'platform' ? 'platform' : 'official';
  const { services } = await getWebContainer();
  const enabledProviders = services.extensions.enabledPlatforms();
  const officialCount = services.webSources.countVisibleCompanies();
  // 旧链接不能恢复已停用的平台面板，回退到清单中的首个可用平台。
  const provider =
    isPlatformProviderKey(selectedProvider) && enabledProviders.includes(selectedProvider)
      ? selectedProvider
      : enabledProviders[0];
  return (
    <main className={styles.layout} id="main-content" tabIndex={-1}>
      <div className={styles.toolbar} data-source-toolbar>
        <SourceTabs
          active={channel}
          officialCount={officialCount}
          platformCount={enabledProviders.length}
        />
      </div>
      <NavigationPanel
        viewKey={channel === 'official' ? channel : `platform:${provider ?? ''}`}
        loadingLabel={channel === 'official' ? '正在加载官网来源' : '正在加载统一招聘平台'}
        fallbackClassName={styles.panel}
      >
        {channel === 'official' ? (
          <OfficialSources services={services} total={officialCount} parameters={parameters} />
        ) : (
          <PlatformSources
            services={services}
            provider={provider}
            enabledProviders={enabledProviders}
          />
        )}
      </NavigationPanel>
    </main>
  );
}

/** 先按公司分页，再加载当前页卡片；全部同步单独读取全目录的可执行渠道 ID。 */
async function OfficialSources({
  services,
  total,
  parameters,
}: Readonly<{
  services: SourceServices;
  total: number;
  parameters: SearchParameterSource;
}>): Promise<ReactElement> {
  await browserTestRenderDelay('sources-official');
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
  return (
    <>
      {total > 0 ? (
        <div className={styles.syncAll}>
          <SourceChannelSyncAction
            channelIds={services.webSources.listSyncableChannelIds()}
            contextLabel="全部官网来源"
            actionLabel="全部同步"
            syncReady={syncReady}
          />
        </div>
      ) : null}
      <div className={styles.panel}>
        {!syncReady ? (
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
        {companies.size === 0 ? (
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
              {Array.from(companies, ([companyId, channels]) => (
                <CompanySourceCard
                  key={companyId}
                  channels={channels}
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
      </div>
    </>
  );
}

/** 平台面板只读取所选且已启用的平台快照，不查询官网运行和调度。 */
async function PlatformSources({
  services,
  provider,
  enabledProviders,
}: Readonly<{
  services: SourceServices;
  provider: PlatformProviderKey | undefined;
  enabledProviders: readonly PlatformProviderKey[];
}>): Promise<ReactElement> {
  await browserTestRenderDelay('sources-platform');
  return (
    <div className={styles.panel}>
      {provider ? (
        <div className={styles.platformLayout}>
          <PlatformBrowser
            key={provider}
            provider={provider}
            enabledProviders={enabledProviders}
            initial={services[provider].snapshot()}
          />
        </div>
      ) : (
        <section className="empty-state page-empty-state" aria-labelledby="platform-empty-title">
          <h2 id="platform-empty-title">统一招聘平台不可用</h2>
          <NavigationLink className="button-primary" href="/extensions">
            去启用平台插件
          </NavigationLink>
        </section>
      )}
    </div>
  );
}
