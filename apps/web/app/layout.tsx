import type { Metadata } from 'next';
import type { ReactElement, ReactNode } from 'react';
import { NavigationLink } from './components/layout/navigation-pending.js';
import { SiteNav } from './components/layout/site-nav.js';
import './styles.css';
import styles from './app-shell.module.css';
import { ToastProvider } from './components/toast-provider.js';
import { PluginMediaProvider } from './components/plugin-media.js';
import { getPluginImageUrls, getWebPluginMedia } from '../src/server/plugin-media.js';

export const metadata: Metadata = {
  title: {
    default: '工作台 — JobHunter',
    template: '%s — JobHunter',
  },
  description: '个人求职 Agent 本地管理台',
  icons: { icon: '/assets/brand/jobhunter-logo.png' },
};

export default async function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>): Promise<ReactElement> {
  const media = await getWebPluginMedia();
  const urls = await getPluginImageUrls(media);
  return (
    <html lang="zh-CN">
      <body className={styles.body}>
        <ToastProvider>
          <a className="skip-link" href="#main-content">
            跳到主要内容
          </a>
          <header className={styles.header}>
            <NavigationLink className={styles.brand} href="/" prefetch={false}>
              <img
                className={styles.brandMark}
                src="/assets/brand/jobhunter-logo.png"
                alt=""
                width={30}
                height={30}
                data-brand-logo="navigation"
              />
              <span>JobHunter</span>
            </NavigationLink>
            <SiteNav />
          </header>
          <PluginMediaProvider links={{ companyLogos: media.companyLogos, urls }}>
            {children}
          </PluginMediaProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
