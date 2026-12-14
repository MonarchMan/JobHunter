'use client';

import { useTableRouter } from '../components/lists/table-request.js';
import { NavigationLink } from '../components/layout/navigation-pending.js';
import type { ReactElement } from 'react';
import { useRef, useState } from 'react';
import type { WebTask } from '@jobhunter/recruitment/contracts/web';
import { mutationHeaders } from '../../src/client/csrf.js';
import styles from './task-actions.module.css';
import { Icon } from '../components/ui-icon.js';
import { useToast } from '../components/toast-provider.js';

interface ActionResponse {
  readonly error?: { readonly message?: string };
  readonly data?: { readonly retried?: number; readonly deduplicated?: boolean };
}

/** 操作所需安全字段；业务类型不参与按钮资格判断。 */
interface TaskActionsProps {
  readonly task: WebTask;
  readonly size?: 'compact' | 'regular';
  readonly onComplete?: () => void;
}

/** 每一轮失败使用独立令牌，失败响应重发沿用当前令牌。 */
export function TaskActions({ task, ...props }: TaskActionsProps): ReactElement | null {
  // 只读和已结束的行不订阅路由、通知，也不创建操作令牌。
  const batch = task.kind === 'source_job_detail_batch';
  const canRetry = batch
    ? (task.jobDetailBatch?.counts.failed ?? 0) > 0
    : task.queueManaged && task.status === 'failed';

  if (!batch && !task.queueManaged)
    return task.managementHref ? (
      <NavigationLink href={task.managementHref}>查看流程</NavigationLink>
    ) : (
      <small>{task.taskType === 'maintenance.sqlite' ? '系统自动维护' : '由外部流程管理'}</small>
    );
  if (!canRetry && (batch || (task.status !== 'pending' && task.status !== 'running'))) return null;

  const identity = [
    task.id,
    task.status,
    task.attemptCount,
    task.finishedAt,
    task.jobDetailBatch?.counts.failed,
  ].join(':');
  return <TaskActionButtons key={identity} task={task} canRetry={canRetry} {...props} />;
}

/** 真实任务按状态操作；聚合批次仅重试失败成员，不提供虚假的批次取消。 */
function TaskActionButtons({
  task,
  canRetry,
  size = 'compact',
  onComplete,
}: TaskActionsProps & { canRetry: boolean }): ReactElement {
  const router = useTableRouter();
  const [retryToken, setRetryToken] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const { showToast } = useToast();
  const batch = task.kind === 'source_job_detail_batch';
  const act = async (action: 'retry' | 'cancel'): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const response = await fetch(`/api/tasks/${task.id}/${action}`, {
        method: 'POST',
        headers: await mutationHeaders(),
        body: JSON.stringify(
          action === 'retry' ? { idempotencyToken: retryToken, targetKind: task.kind } : {},
        ),
      });
      const result = (await response.json()) as ActionResponse;
      if (!response.ok) throw new Error(result.error?.message ?? '任务操作失败。');
      // 批次最大尝试次数可能不变；已确认的操作结束后换令牌，下一轮失败仍可重试。
      if (action === 'retry') setRetryToken(crypto.randomUUID());
      showToast(
        action === 'cancel'
          ? '取消请求已提交。'
          : batch
            ? result.data?.deduplicated
              ? '该批次重试请求已处理。'
              : `已重新入队 ${String(result.data?.retried ?? 0)} 个失败任务。`
            : '任务已重新入队。',
      );
      onComplete?.();
      router.refresh();
    } catch (error) {
      showToast(error instanceof Error ? error.message : '任务操作失败。', 'error');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <div
      className={[styles.cell, size === 'regular' ? styles.regular : null]
        .filter(Boolean)
        .join(' ')}
    >
      {canRetry ? (
        <button
          type="button"
          className="button-primary"
          aria-label={batch ? `重试失败项 ${task.id}` : `重试任务 ${task.id}`}
          title={batch ? '重试失败项' : '重试'}
          disabled={busy}
          onClick={() => {
            void act('retry');
          }}
        >
          <Icon name="refresh" size={size === 'regular' ? 18 : 14} />
        </button>
      ) : (
        <button
          type="button"
          className={styles.cancel}
          aria-label={`取消任务 ${task.id}`}
          disabled={busy}
          onClick={() => {
            void act('cancel');
          }}
        >
          {size === 'regular' ? '取消' : <Icon name="close" size={14} />}
        </button>
      )}
    </div>
  );
}
