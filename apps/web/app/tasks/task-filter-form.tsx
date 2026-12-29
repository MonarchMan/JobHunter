'use client';

import {
  Fragment,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useRouter, useSearchParams } from 'next/navigation.js';
import { withReturnHref } from '../../src/shared/context-navigation.js';
import { SearchButton } from '../components/forms/search-button.js';
import { NavigationLink } from '../components/layout/navigation-pending.js';
import { TaskRefreshControls } from './task-auto-refresh.js';
import styles from './page.module.css';
import dataTableStyles from '../components/lists/data-table.module.css';
import { DataTableLoading } from '../components/lists/data-table-loading.js';
import { useTableRouter } from '../components/lists/table-request.js';

/** 搜索和清除携带目标 URL；刷新保持当前 URL，不为错过的刷新排队。 */
type TaskNavigation =
  { kind: 'search' | 'clear'; href: string } | { kind: 'refresh'; manual: boolean };

/** 清除任务条件不改变展示偏好。时间范围同时影响两张表，变更时两者均从首页开始。 */
function clearFiltersHref(current: URLSearchParams): string {
  const keep = new URLSearchParams();
  for (const key of ['taskPageSize', 'agentPageSize', 'currency', 'agentPage']) {
    if (key === 'agentPage' && (current.get('range') ?? 'today') !== 'today') continue;
    const value = current.get(key);
    if (value) keep.set(key, value);
  }
  return withReturnHref(
    keep.size ? `/tasks?${keep.toString()}` : '/tasks',
    current.get('returnTo'),
  );
}

/** 统一调度任务筛选与刷新。仅字段随 URL 重置，刷新偏好与尚未派发的用户意图留在表单。 */
export function TaskFilterForm({
  revision,
  fieldsKey,
  fields,
  children,
}: {
  revision: string;
  fieldsKey: string;
  fields: ReactNode;
  children: ReactNode;
}): ReactElement {
  const router = useRouter();
  const location = useSearchParams();
  const clearHref = clearFiltersHref(location);
  const [reset, setReset] = useState(0);
  const tableRouter = useTableRouter();
  const active = useRef<TaskNavigation | null>(null);
  const queued = useRef<TaskNavigation | null>(null);
  const [searching, setSearching] = useState(false);
  const [updated, setUpdated] = useState(false);
  const [pending, startTransition] = useTransition();
  const [committed, setCommitted] = useState<TaskNavigation | null>(null);

  // 1、同步占位；即使连按提交或同一帧收到可见性事件，也只启动一次路由操作。
  const dispatch = useCallback(
    (next: TaskNavigation): void => {
      if (active.current) {
        if (active.current.kind === 'refresh' && next.kind !== 'refresh' && !queued.current) {
          queued.current = next;
          setSearching(true);
        }
        return;
      }
      active.current = next;
      setSearching(next.kind !== 'refresh');
      startTransition(() => {
        if (next.kind === 'refresh') (next.manual ? tableRouter : router).refresh();
        else {
          // 相同 URL 不会改变 fieldsKey，仍需清除输入框和自定义下拉框中的草稿。
          if (next.kind === 'clear') setReset((value) => value + 1);
          router.push(next.href);
        }
        // 缓存命中或相同 URL 也能标识本次提交，不要求忙态一定被绘制。
        setCommitted(next);
      });
    },
    [router, tableRouter],
  );

  // 2、等路由提交后才交接给已排队的筛选；过期刷新不再补发。
  useLayoutEffect(() => {
    if (pending || !committed || active.current !== committed) return;
    active.current = null;
    if (committed.kind === 'refresh') setUpdated(true);
    const next = queued.current;
    queued.current = null;
    if (next) dispatch(next);
    else setSearching(false);
  }, [committed, pending, dispatch]);
  const refresh = useCallback(
    (manual: boolean) => {
      dispatch({ kind: 'refresh', manual });
    },
    [dispatch],
  );

  return (
    <>
      <form
        method="get"
        action="/tasks"
        aria-label="任务筛选"
        aria-busy={searching}
        className={styles.filters}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const query = new URLSearchParams();
          for (const [name, value] of new FormData(event.currentTarget)) {
            // 多选字段按 HTML 表单提交多个同名值，URL 中合并成逗号分隔的筛选值。
            if (typeof value === 'string' && value.trim()) {
              query.set(name, [query.get(name), value.trim()].filter(Boolean).join(','));
            }
          }
          if (query.get('range') !== (location.get('range') ?? 'today')) query.delete('agentPage');
          dispatch({ kind: 'search', href: `/tasks?${query.toString()}` });
        }}
      >
        <Fragment key={fieldsKey + String(reset)}>{fields}</Fragment>
        <SearchButton busy={searching} />
        <NavigationLink
          className="button-secondary"
          href={clearHref}
          onNavigate={(event) => {
            event.preventDefault();
            dispatch({ kind: 'clear', href: clearHref });
          }}
        >
          清除
        </NavigationLink>
        <TaskRefreshControls
          revision={revision}
          refresh={refresh}
          updated={updated}
          busy={pending || searching}
        />
      </form>
      <section
        className={['panel', dataTableStyles.panel].filter(Boolean).join(' ')}
        aria-labelledby="task-heading"
        data-task-section
      >
        <h2 id="task-heading" tabIndex={-1} className={styles.tableAnchor}>
          后台任务
        </h2>
        <DataTableLoading loading={searching}>{children}</DataTableLoading>
      </section>
    </>
  );
}
