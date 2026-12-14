'use client';

import { useRouter } from 'next/navigation.js';
import type { ReactElement } from 'react';
import { useCallback, useEffect, useState, useTransition } from 'react';
import styles from './task-auto-refresh.module.css';
import { Icon } from '../components/ui-icon.js';
import { useTableRouter } from '../components/lists/table-request.js';

export function TaskAutoRefresh({ compact = false }: { compact?: boolean } = {}): ReactElement {
  const router = useRouter();
  const tableRouter = useTableRouter();
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [refreshing, startRefresh] = useTransition();

  const refresh = useCallback(
    (manual: boolean): void => {
      startRefresh(() => {
        (manual ? tableRouter : router).refresh();
        setUpdatedAt(new Date());
      });
    },
    [router, tableRouter],
  );

  return (
    <TaskRefreshControls
      compact={compact}
      refresh={refresh}
      busy={refreshing}
      updated={updatedAt !== null}
    />
  );
}

/** 刷新入口只发出意图，由所属视图决定能否发送请求。暂停不影响手动刷新。 */
export function TaskRefreshControls({
  compact = false,
  refresh,
  busy,
  updated,
}: {
  compact?: boolean;
  refresh: (manual: boolean) => void;
  busy: boolean;
  updated: boolean;
}): ReactElement {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh(false);
    }, 10000);
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') refresh(false);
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
      {updated && !compact ? <small>刚刚更新</small> : null}
      <button
        type="button"
        className="button-muted"
        onClick={() => {
          refresh(true);
        }}
        disabled={busy}
        aria-label={busy ? '正在刷新…' : '立即刷新'}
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
