import type { ReactElement, ReactNode } from 'react';
import { SettingsNavigation } from './settings-navigation.js';
import { SettingsSaveButton, SettingsSaveProvider } from './settings-save.js';
import { ContextReturnLink } from '../components/layout/context-navigation.js';
import styles from './settings.module.css';

/** 加载表单和定位分区时共用页面标题与目录。 */
export default function SettingsLayout({ children }: { children: ReactNode }): ReactElement {
  return (
    <main id="main-content" tabIndex={-1} className={styles.page}>
      <ContextReturnLink />
      <h1 className={styles.pageTitle}>设置</h1>
      <SettingsSaveProvider>
        <div className={styles.layout}>
          <SettingsNavigation />
          <div id="settings-content" className={styles.content}>
            {children}
            <SettingsSaveButton />
          </div>
        </div>
      </SettingsSaveProvider>
    </main>
  );
}
