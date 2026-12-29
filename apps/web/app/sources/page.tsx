import {
  isPlatformProviderKey,
  type PlatformProviderKey,
} from '@jobhunter/recruitment/contracts/platform';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { NavigationLink } from '../components/layout/navigation-pending.js';
import { ContextReturnLink } from '../components/layout/context-navigation.js';
import { NavigationPanel } from '../components/layout/navigation-panel.js';
import { getWebContainer } from '../../src/server/container.js';
import { browserTestRenderDelay } from '../../src/server/browser-test-render-delay.js';
import { firstSearchParameter, type SearchParameterSource } from '../../src/server/job-query.js';
import { SourceTabs, type SourceChannel } from './source-tabs.js';
import styles from './page.module.css';
import { PlatformBrowser } from './platform-browser.js';

import { OfficialSources } from './official-sources.js';
import { readOfficialSources } from '../../src/server/official-sources.js';
import { readEditableSettings } from '@jobhunter/common/config/editable-settings';
import { runtimeSettingsInput } from '../../src/server/settings-runtime.js';
import { ExtensionNavigationNotice } from '../components/extension-navigation-notice.js';

export const dynamic = 'force-dynamic';
// 仅复用同一地址的短期导航结果，官网列表和平台状态仍按各自的刷新机制读取。
export const unstable_dynamicStaleTime = 5;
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
  const extensionId = firstSearchParameter(parameters, 'extension');
  const closedExtensionName = extensionId
    ? services.extensions.list().find((item) => item.id === extensionId && !item.enabled)?.name
    : null;
  return (
    <main
      className={[styles.layout, channel === 'official' && styles.officialLayout]
        .filter(Boolean)
        .join(' ')}
      id="main-content"
      tabIndex={-1}
    >
      {extensionId ? (
        <ExtensionNavigationNotice
          closedExtensionName={closedExtensionName ?? null}
          subject="来源"
        />
      ) : null}
      <div className={styles.toolbar} data-source-toolbar>
        <ContextReturnLink />
        <SourceTabs
          active={channel}
          officialCount={officialCount}
          platformCount={enabledProviders.length}
        />
      </div>
      <NavigationPanel
        viewKey={channel}
        loadingLabel={channel === 'official' ? '正在加载官网来源' : '正在加载统一招聘平台'}
        fallbackClassName={styles.panel}
      >
        {channel === 'official'
          ? renderOfficialSources({ services, total: officialCount, parameters })
          : renderPlatformSources({ services, provider, enabledProviders })}
      </NavigationPanel>
    </main>
  );
}

/** 先按公司分页，再加载当前页卡片；全部同步跨页读取筛选范围内的可执行渠道 ID。 */
async function renderOfficialSources({
  services,
  total,
  parameters,
}: Readonly<{
  services: SourceServices;
  total: number;
  parameters: SearchParameterSource;
}>): Promise<ReactElement> {
  await browserTestRenderDelay('sources-official');
  return (
    <OfficialSources initial={readOfficialSources(services, parameters, total)} at={Date.now()} />
  );
}

/** 平台面板只读取所选且已启用的平台快照，不查询官网运行和调度。 */
async function renderPlatformSources({
  services,
  provider,
  enabledProviders,
}: Readonly<{
  services: SourceServices;
  provider: PlatformProviderKey | undefined;
  enabledProviders: readonly PlatformProviderKey[];
}>): Promise<ReactElement> {
  await browserTestRenderDelay('sources-platform');
  const runtime = readEditableSettings(runtimeSettingsInput());
  return (
    <div className={styles.panel}>
      {provider ? (
        <div className={styles.platformLayout}>
          <PlatformBrowser
            key={provider}
            provider={provider}
            enabledProviders={enabledProviders}
            initial={services[provider].snapshot()}
            requestIntervalMs={runtime.providerIntervals[provider] ?? null}
            defaultRequestIntervalMs={runtime.intervalMs}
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
