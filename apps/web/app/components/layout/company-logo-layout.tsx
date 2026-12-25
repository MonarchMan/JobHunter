import type { ReactElement, ReactNode } from 'react';
import { getWebPluginMedia } from '../../../src/server/plugin-media.js';
import { PluginMediaProvider } from '../plugin-media.js';

/** 仅向使用公司图片的子树传递名称与逻辑地址，文件摘要仍由可见图片按需查询。 */
export async function CompanyLogoLayout({
  children,
}: Readonly<{ children: ReactNode }>): Promise<ReactElement> {
  const media = await getWebPluginMedia();
  return <PluginMediaProvider companyLogos={media.companyLogos}>{children}</PluginMediaProvider>;
}
