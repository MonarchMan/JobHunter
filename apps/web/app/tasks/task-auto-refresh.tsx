'use client';

import { hasRevisionStream } from '../components/query-provider.js';
import { useRouter } from 'next/navigation.js';
import type { ReactElement } from 'react';
import {
  createContext,
  useContext,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
} from 'react';
import styles from './task-auto-refresh.module.css';
import { Icon } from '../components/ui-icon.js';
import { useTableRouter } from '../components/lists/table-request.js';

type PauseState = readonly [boolean, (paused: boolean) => void];
const PauseContext = createContext<PauseState | null>(null);

/** 同一页签的两张表和今日摘要共用暂停状态，筛选和手动刷新不重置。 */
export function TaskRefreshScope({ children }: { children: ReactNode }): ReactElement {
  const state = useState(false);
  return <PauseContext.Provider value={state}>{children}</PauseContext.Provider>;
}

export function useTaskPause(): PauseState {
  const state = useContext(PauseContext);
  if (!state) throw new Error('任务视图缺少刷新作用域。');
  return state;
}

export function TaskAutoRefresh({
  compact = false,
  revision,
  rolling,
}: {
  compact?: boolean;
  revision: string;
  rolling: boolean;
}): ReactElement {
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
      revision={revision}
      rolling={rolling}
      refresh={refresh}
      busy={refreshing}
      updated={updatedAt !== null}
    />
  );
}

/** 刷新入口只发出意图，由所属视图决定能否发送请求。暂停不影响手动刷新。 */
export function TaskRefreshControls({
  compact = false,
  revision,
  rolling = false,
  refresh,
  busy,
  updated,
}: {
  compact?: boolean;
  revision: string;
  rolling?: boolean;
  refresh: (manual: boolean) => void;
  busy: boolean;
  updated: boolean;
}): ReactElement {
  const [paused, setPaused] = useTaskPause();
  // 独立页面与 API 可能使用不同的 SQLite 连接。记住已触发刷新的一次探测，避免重复比较不同连接的计数。
  const observed = useRef(revision);
  useEffect(() => {
    if (paused || busy) return;
    let timer: number;
    let request: AbortController | undefined;
    let delay = 10_000;
    // 上海日期边界与小时桶无需数据库写入也会变化，滚动窗口还需处理请求自然移出。
    const period = rolling ? 60_000 : compact ? 3_600_000 : 86_400_000;
    const windowKey = (): number => Math.floor((Date.now() + 8 * 3_600_000) / period);
    let previous = windowKey();
    const schedule = (): void => {
      if (!document.hidden) timer = window.setTimeout(() => void check(), delay);
    };
    async function check(): Promise<void> {
      if (document.hidden) return;
      if (hasRevisionStream()) {
        if (previous !== windowKey()) {
          previous = windowKey();
          refresh(false);
        }
        delay = 60_000;
        schedule();
        return;
      }
      const controller = new AbortController();
      request = controller;
      try {
        const response = await fetch('/api/tasks/activity', {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        if (!response.ok) throw Error();
        const { data } = (await response.json()) as { data: { revision: string; active: boolean } };
        if (controller.signal.aborted) return;
        if (typeof data.revision !== 'string' || typeof data.active !== 'boolean') throw Error();
        const changed = observed.current !== data.revision && revision !== data.revision;
        observed.current = data.revision;
        if (changed || previous !== windowKey()) {
          previous = windowKey();
          refresh(false);
        }
        delay = changed || data.active ? 10_000 : Math.min(delay * 2, 60_000);
      } catch {
        // 探测端点临时不可用时仍允许原有刷新路径取得最新状态。
        if (controller.signal.aborted) return;
        delay = 10_000;
        refresh(false);
      }
      schedule();
    }
    const stop = (): void => {
      window.clearTimeout(timer);
      request?.abort();
    };
    const onVisibilityChange = (): void => {
      stop();
      if (document.hidden) return;
      delay = 10_000;
      refresh(false);
      schedule();
    };
    schedule();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [paused, busy, refresh, revision, compact, rolling]);

  return (
    <div className={styles.refresh} aria-live="polite" data-task-refresh>
      {!compact && <span>{paused ? '自动刷新已暂停' : '自动刷新'}</span>}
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
          setPaused(!paused);
        }}
      >
        <Icon name={paused ? 'play' : 'pause'} size={18} />
      </button>
    </div>
  );
}
