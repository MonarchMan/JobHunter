import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { getWebContainer } from '../../src/server/container.js';
import { browserTestRenderDelay } from '../../src/server/browser-test-render-delay.js';
import { PageHeader } from '../components/layout/page-header.js';
import { ExtensionBrowser } from './extension-browser.js';
import styles from './extensions.module.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '扩展' };

/** 首屏从当前宿主装配的纯目录读取详情和启用状态。 */
export default async function ExtensionsPage(): Promise<ReactElement> {
  await browserTestRenderDelay('extensions');
  const { extensions } = (await getWebContainer()).services;
  return (
    <main id="main-content" className={styles.page} tabIndex={-1}>
      <PageHeader title="扩展" />
      <ExtensionBrowser initial={extensions.list()} />
    </main>
  );
}
