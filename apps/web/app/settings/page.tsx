import type { Metadata } from 'next';
import { Suspense, type ReactElement } from 'react';
import { getWebContainer } from '../../src/server/container.js';
import { browserTestRenderDelay } from '../../src/server/browser-test-render-delay.js';
import { SectionLoading } from '../components/layout/section-loading.js';
import { renderSection } from '../components/layout/render-section.js';
import { SettingsForm } from './settings-form.js';
import { MailboxSettings } from './mailbox-settings.js';
import { runtimeSettingsInput, settingsOverview } from '../../src/server/settings-runtime.js';
import { readEditableSettings } from '@jobhunter/common/config/editable-settings';
import { RuntimeSettings } from './runtime-settings.js';
import { DevSettingsApiWarmup } from './dev-settings-api-warmup.js';
import styles from './settings.module.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '设置' };
/** 按数据来源独立加载工作流、邮箱以及日常运行配置。 */
export default function SettingsPage(): ReactElement {
  return (
    <>
      {process.env.NODE_ENV === 'development' ? <DevSettingsApiWarmup /> : null}
      <section
        id="settings-workflow"
        className={styles.settingsPanel}
        aria-labelledby="settings-title"
      >
        <div className={styles.sectionHeading}>
          <h2 className={styles.panelTitle} id="settings-title">
            工作流偏好
          </h2>
        </div>
        {renderSection(renderWorkflowSettings(), <SectionLoading label="正在加载工作流偏好" />)}
      </section>
      <section
        id="settings-mailbox"
        className={styles.settingsPanel}
        aria-labelledby="mailbox-title"
      >
        <Suspense
          fallback={
            <>
              <div className={styles.sectionHeading}>
                <h2 className={styles.panelTitle} id="mailbox-title">
                  邮箱连接
                </h2>
              </div>
              <SectionLoading label="正在加载邮箱连接" />
            </>
          }
        >
          <MailboxSection />
        </Suspense>
      </section>
      <Suspense
        fallback={
          <>
            <section id="settings-runtime" className={styles.settingsPanel} aria-label="运行设置">
              <SectionLoading label="正在加载运行设置" />
            </section>
            <section
              id="settings-maintenance"
              className={styles.settingsPanel}
              aria-label="数据管理"
            >
              <SectionLoading label="正在加载数据管理" />
            </section>
          </>
        }
      >
        <RuntimeSection />
      </Suspense>
    </>
  );
}

/** 运行值和备份摘要来自同一个本地实例。 */
async function RuntimeSection(): Promise<ReactElement> {
  return <RuntimeSettings initial={await settingsOverview()} />;
}

/** 工作流偏好不等待邮箱状态。 */
async function renderWorkflowSettings(): Promise<ReactElement> {
  const container = await getWebContainer();
  return <SettingsForm settings={container.services.settings.get()} />;
}

/** 邮箱快照独立加载，不阻塞其他设置。 */
async function MailboxSection(): Promise<ReactElement> {
  await browserTestRenderDelay('mailbox');
  const container = await getWebContainer();
  const runtime = readEditableSettings(runtimeSettingsInput());
  const gmail = container.mailOAuth.gmail;
  // 只有未配置时才给浏览器回调地址。凭据库故障不应阻断其他邮箱和设置。
  const [initial, gmailSetup] = await Promise.all([
    container.services.mailboxes.snapshot(),
    gmail.read().then(
      (client) => (client ? null : gmail.redirectUri),
      () => 'unavailable',
    ),
  ]);
  return (
    <MailboxSettings
      initial={initial}
      gmailSetup={gmailSetup}
      mailModelMode={runtime.mailModelMode}
      modelAvailable={Boolean(runtime.baseUrl && runtime.model && runtime.hasKey)}
    />
  );
}
