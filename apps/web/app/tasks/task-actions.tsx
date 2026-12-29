'use client';

import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { WebTask } from '@jobhunter/recruitment/contracts/web';
import { mutationHeaders } from '../../src/client/csrf.js';
import styles from './task-actions.module.css';
import { Icon } from '../components/ui-icon.js';
import { useToast } from '../components/toast-provider.js';

interface ActionResponse {
  readonly error?: { readonly message?: string };
}

/** 同一任务的行按钮和弹窗共用一次提交，关闭弹窗不会释放操作锁。 */
const ActionContext = createContext<{
  busy: boolean;
  act: (task: WebTask, action: 'retry' | 'cancel') => Promise<void>;
} | null>(null);

/** 按任务行隔离操作，不阻塞其他任务和分页。 */
export function TaskActionScope({
  children,
  onComplete,
}: Readonly<{ children: ReactNode; onComplete: () => Promise<void> }>): ReactElement {
  const retry = useRef<{ identity: string; token: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const { showToast } = useToast();
  const act = async (task: WebTask, action: 'retry' | 'cancel'): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      // 响应丢失时，换入口重发也要使用原令牌。新一轮失败使用新令牌。
      if (action === 'retry') {
        const identity = [task.id, task.status, task.attemptCount, task.finishedAt].join(':');
        if (retry.current?.identity !== identity)
          retry.current = { identity, token: crypto.randomUUID() };
      }
      const response = await fetch(`/api/tasks/${task.id}/${action}`, {
        method: 'POST',
        headers: await mutationHeaders(),
        body: JSON.stringify(
          action === 'retry'
            ? { idempotencyToken: retry.current?.token, targetKind: task.kind }
            : {},
        ),
      });
      const result = (await response.json()) as ActionResponse;
      if (!response.ok) throw new Error(result.error?.message ?? '任务操作失败。');
      // 已确认的操作结束后更换令牌，下一轮失败仍可重试。
      retry.current = null;
      showToast(action === 'cancel' ? '取消请求已提交。' : '任务已重新入队。');
      // 只锁定操作行。翻页由表格独立处理，迟到的回执不能再发起路由刷新。
      await onComplete();
    } catch (error) {
      showToast(error instanceof Error ? error.message : '任务操作失败。', 'error');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return <ActionContext.Provider value={{ busy, act }}>{children}</ActionContext.Provider>;
}

/** 按当前任务状态决定两个入口可执行的操作。 */
export function TaskActions({
  task,
  size = 'compact',
}: Readonly<{
  task: WebTask;
  size?: 'compact' | 'regular';
}>): ReactElement | null {
  const context = useContext(ActionContext);
  if (!context || !task.queueManaged) return null;
  const canRetry = task.status === 'failed' || task.status === 'cancelled';
  if (!canRetry && task.status !== 'pending' && task.status !== 'running') return null;
  const { busy, act } = context;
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
          aria-label={`重试任务 ${task.id}`}
          title="重试"
          disabled={busy}
          onClick={() => {
            void act(task, 'retry');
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
            void act(task, 'cancel');
          }}
        >
          {size === 'regular' ? '取消' : <Icon name="close" size={14} />}
        </button>
      )}
    </div>
  );
}
