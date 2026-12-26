'use client';

import { useEffect } from 'react';

/** 只拦截离开当前页的操作。同路径不同视图可补充判定，目录定位和下载不影响草稿。 */
export function useLeaveConfirmation(
  dirty: boolean,
  message: string,
  leavesSamePathView?: (destination: URL) => boolean,
): void {
  useEffect(() => {
    if (!dirty) return;
    const confirmLeave = (): boolean => window.confirm(message);
    const leavesView = (destination: URL): boolean =>
      destination.pathname !== location.pathname || Boolean(leavesSamePathView?.(destination));
    const onClick = (event: MouseEvent): void => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest<HTMLAnchorElement>('a[href]');
      if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self'))
        return;
      if (link.origin === location.origin && leavesView(new URL(link.href)) && !confirmLeave()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    // 客户端路由的同文档后退不会触发 beforeunload，在历史项切换前确认。
    const navigation =
      'navigation' in window && window.navigation instanceof EventTarget ? window.navigation : null;
    const onTraverse = (event: Event): void => {
      const move = event as Event & {
        navigationType: string;
        destination: { url: string; sameDocument: boolean };
      };
      if (
        move.navigationType === 'traverse' &&
        move.cancelable &&
        move.destination.sameDocument &&
        leavesView(new URL(move.destination.url)) &&
        !confirmLeave()
      )
        event.preventDefault();
    };
    const onUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };
    document.addEventListener('click', onClick, true);
    navigation?.addEventListener('navigate', onTraverse);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('click', onClick, true);
      navigation?.removeEventListener('navigate', onTraverse);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [dirty, message, leavesSamePathView]);
}
