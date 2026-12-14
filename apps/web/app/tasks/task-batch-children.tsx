'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { WebTaskChildren } from '@jobhunter/recruitment/contracts/web';
import { DataTable } from '../components/lists/data-table.js';
import { TruncatedText } from '../components/lists/truncated-text.js';
import { taskStatusLabels } from '../components/status-labels.js';
import { TaskActions } from './task-actions.js';
import styles from './diagnostic-details.module.css';
import tableStyles from '../components/lists/data-table.module.css';

/** 批次详情按需分页；同一刷新代次更新子项，迟到响应不得覆盖新页。 */
export function TaskBatchChildren({
  batchId,
  revision,
  onComplete,
}: Readonly<{
  batchId: string;
  revision: string;
  onComplete: () => void;
}>): ReactElement {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<WebTaskChildren | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    // 只有打开批次详情才需要解析子任务契约。
    void Promise.all([
      import('@jobhunter/recruitment/contracts/web'),
      fetch(`/api/tasks/${batchId}/children?page=${String(page)}`, {
        cache: 'no-store',
        signal: controller.signal,
      }),
    ])
      .then(async ([{ webTaskChildrenSchema }, response]) => {
        const body = (await response.json()) as { data?: unknown; error?: { message?: string } };
        if (!response.ok) throw new Error(body.error?.message ?? '子任务加载失败。');
        const data = webTaskChildrenSchema.parse(body.data);
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : '子任务加载失败。');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [batchId, page, revision]);

  return (
    <section aria-label="子任务" className={styles.childTasks}>
      <h3>子任务</h3>
      {error ? (
        <p role="alert">
          {error}{' '}
          <button type="button" onClick={onComplete}>
            重新加载
          </button>
        </p>
      ) : null}
      <DataTable
        label="职位详情子任务"
        columns={['任务 ID', '状态', '尝试', '错误', '操作']}
        tableClassName={[tableStyles.compact, styles.childTable].filter(Boolean).join(' ')}
        loading={loading}
        empty={
          !result?.tasks.length ? <span>{loading ? '正在加载' : '暂无子任务'}</span> : undefined
        }
        pagination={
          result ? (
            <nav aria-label="子任务分页" className={styles.childPagination}>
              <button
                type="button"
                disabled={loading || result.pagination.current <= 1}
                onClick={() => {
                  setPage(result.pagination.current - 1);
                }}
              >
                上一页
              </button>
              <span>
                {' '}
                {result.pagination.current} / {result.pagination.totalPages}{' '}
              </span>
              <button
                type="button"
                disabled={loading || result.pagination.current >= result.pagination.totalPages}
                onClick={() => {
                  setPage(result.pagination.current + 1);
                }}
              >
                下一页
              </button>
            </nav>
          ) : undefined
        }
      >
        {result?.tasks.map((task) => (
          <tr role="row" key={task.id}>
            <td role="cell">
              <TruncatedText value={task.id} />
            </td>
            <td role="cell">{taskStatusLabels[task.status]}</td>
            <td role="cell">{task.attemptCount}</td>
            <td role="cell">
              {task.errorSummary ? <TruncatedText value={task.errorSummary} /> : '—'}
            </td>
            <td role="cell">
              <TaskActions task={task} onComplete={onComplete} />
            </td>
          </tr>
        ))}
      </DataTable>
    </section>
  );
}
