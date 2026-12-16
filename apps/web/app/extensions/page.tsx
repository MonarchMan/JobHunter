import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { getWebQueries } from '../../src/server/web-queries.js';
import { browserTestRenderDelay } from '../../src/server/browser-test-render-delay.js';
import { PageHeader } from '../components/layout/page-header.js';
import { renderSection } from '../components/layout/render-section.js';
import Loading from '../default-loading.js';
import { ExtensionBrowser } from './extension-browser.js';
import styles from './extensions.module.css';

export const dynamic = 'force-dynamic';
// 目录只短暂复用；写入成功后由 ExtensionBrowser 显式刷新。
export const unstable_dynamicStaleTime = 5;
export const metadata: Metadata = { title: '扩展' };

/** 快速读取直接返回目录，读取跨事件循环时保留公共加载提示。 */
export default function ExtensionsPage(): Promise<ReactElement> {
  return renderSection(renderDirectory(), <Loading />);
}

/** 首屏从当前宿主装配的纯目录读取详情和启用状态。 */
async function renderDirectory(): Promise<ReactElement> {
  await browserTestRenderDelay('extensions');
  const { extensions } = await getWebQueries();
  return (
    <main id="main-content" className={styles.page} tabIndex={-1}>
      <PageHeader title="扩展" />
      <ExtensionBrowser at={Date.now()} initial={extensions.list()} />
    </main>
  );
}
