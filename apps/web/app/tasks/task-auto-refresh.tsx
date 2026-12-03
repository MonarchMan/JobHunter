'use client';

import { useRouter } from 'next/navigation.js';
import type { ReactElement } from 'react';
import { useCallback, useEffect, useState, useTransition } from 'react';
import styles from './task-auto-refresh.module.css';
import { Icon } from '../components/ui-icon.js';

export function TaskAutoRefresh({ compact = false }: { compact?: boolean } = {}): ReactElement {
  const router = useRouter();
  const [paused, setPaused] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [refreshing, startRefresh] = useTransition();

  const refresh = useCallback((): void => {
    startRefresh(() => {
      router.refresh();
      setUpdatedAt(new Date());
    });
  }, [router]);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 10000);
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [paused, refresh]);

  return (
    <div className={styles.refresh} aria-live="polite" data-task-refresh>
      {!compact && <span>{paused ? '自动刷新已暂停' : '自动刷新 · 每 10 秒'}</span>}
      {updatedAt && !compact ? <small>刚刚更新</small> : null}
      <button
        type="button"
        className="button-muted"
        onClick={refresh}
        disabled={refreshing}
        aria-label={refreshing ? '正在刷新…' : '立即刷新'}
        title="立即刷新"
      >
        <Icon name="refresh" size={18} />
        {compact && <span>刷新</span>}
      </button>
      <button
        type="button"
        className="button-muted"
        aria-label={paused ? '恢复自动刷新' : '暂停自动刷新'}
        title={paused ? '恢复自动刷新' : '暂停自动刷新'}
        aria-pressed={paused}
        onClick={() => {
          setPaused((value) => !value);
        }}
      >
        <Icon name={paused ? 'play' : 'pause'} size={18} />
      </button>
    </div>
  );
}
