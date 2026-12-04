import type { Metadata } from 'next';
import { Suspense, type ReactElement, type ReactNode } from 'react';
import { NavigationLink } from './components/layout/navigation-pending.js';
import { SiteNav } from './components/layout/site-nav.js';
import './styles.css';
import styles from './app-shell.module.css';
import { ToastProvider } from './components/toast-provider.js';
import { PluginMediaProvider } from './components/plugin-media.js';
import { getPluginImageUrls, getWebPluginMedia } from '../src/server/plugin-media.js';
import DefaultLoading from './loading.js';

// 导航与 favicon 使用同一小图，避免切页更新站点图标时解码展示用原图。
const shellBrandIcon = '/assets/brand/jobhunter-mark-96.png';

export const metadata: Metadata = {
  title: {
    default: '工作台 — JobHunter',
    template: '%s — JobHunter',
  },
  description: '个人求职 Agent 本地管理台',
  icons: { icon: { url: shellBrandIcon, sizes: '96x96', type: 'image/png' } },
};

/** 只让页面正文等待插件图片摘要；主导航不依赖媒体或通知上下文。 */
async function PageMedia({ children }: Readonly<{ children: ReactNode }>): Promise<ReactElement> {
  const media = await getWebPluginMedia();
  const urls = await getPluginImageUrls(media);
  return (
    <PluginMediaProvider links={{ companyLogos: media.companyLogos, urls }}>
      {children}
    </PluginMediaProvider>
  );
}

/** 先输出可原生访问的导航，再独立流出正文与它依赖的媒体。 */
export default function RootLayout({ children }: Readonly<{ children: ReactNode }>): ReactElement {
  return (
    <html lang="zh-CN">
      <body className={styles.body}>
        <a className="skip-link" href="#main-content">
          跳到主要内容
        </a>
        <header className={styles.header}>
          <NavigationLink className={styles.brand} href="/" prefetch={false}>
            <img
              className={styles.brandMark}
              src={shellBrandIcon}
              alt=""
              width={30}
              height={30}
              data-brand-logo="navigation"
            />
            <span>JobHunter</span>
          </NavigationLink>
          <SiteNav />
        </header>
        <Suspense fallback={<DefaultLoading />}>
          <ToastProvider>
            <PageMedia>{children}</PageMedia>
          </ToastProvider>
        </Suspense>
      </body>
    </html>
  );
}
