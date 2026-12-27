'use client';

import { useEffect, useRef } from 'react';
import { useToast } from './toast-provider.js';

/** 已关闭插件的跨页导航只提示一次，并清理不进入后续筛选的一次性来源参数。 */
export function ExtensionNavigationNotice({
  closedExtensionName,
  subject,
}: Readonly<{
  closedExtensionName: string | null;
  subject: '职位' | '来源';
}>): null {
  const { showToast } = useToast();
  const notified = useRef<string | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('extension')) {
      url.searchParams.delete('extension');
      // 让 Next.js 同步路由地址。回传框架内部状态会跳过同步，刷新来源时又带回一次性参数。
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
    if (!closedExtensionName) return;
    const key = `${closedExtensionName}:${subject}`;
    if (notified.current === key) return;
    notified.current = key;
    showToast(`「${closedExtensionName}」插件已关闭，相关${subject}已隐藏。`, 'warning', {
      label: '返回扩展页',
      href: '/extensions',
    });
  }, [closedExtensionName, showToast, subject]);
  return null;
}
