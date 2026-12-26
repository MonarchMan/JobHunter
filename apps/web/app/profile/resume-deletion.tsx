'use client';

import type { WebResumeDeletionImpact } from '@jobhunter/user/contracts/web';
import type { ReactElement } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { mutationHeaders } from '../../src/client/csrf.js';
import { useToast } from '../components/toast-provider.js';
import { Icon } from '../components/ui-icon.js';
import styles from './resume-deletion.module.css';

/** 预览和确认共用的接口响应。 */
interface ApiEnvelope<T> {
  readonly data?: T;
  readonly error?: { readonly code?: string; readonly message?: string };
}

/** 显式列出所有受影响的数据，避免新增类型在确认时被遗漏。 */
const countLabels: Record<keyof WebResumeDeletionImpact['counts'], string> = {
  resumeDocuments: '简历文档',
  resumeDrafts: '模板草稿',
  profiles: '个人资料',
  profileVersions: '资料版本',
  matchResults: '匹配结果',
  agentRuns: 'Agent 运行',
  resumeExports: '导出记录',
  artifacts: '独占文件',
};

/** 只在用户打开弹窗后读取影响范围，确认仅创建异步删除任务。 */
export function ResumeDeletion({
  resumeDocumentId,
  onClose,
}: Readonly<{ resumeDocumentId: string; onClose(): void }>): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const endpoint = `/api/resumes/${encodeURIComponent(resumeDocumentId)}/deletion`;
  const [impact, setImpact] = useState<WebResumeDeletionImpact | null>(null);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [changed, setChanged] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [token] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
    };
  }, []);

  // 1、关闭或重新预览时取消上一次请求，过期响应不能覆盖新范围。
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const preview = async (): Promise<void> => {
      try {
        const response = await fetch(endpoint, { cache: 'no-store', signal });
        const body = (await response.json()) as ApiEnvelope<WebResumeDeletionImpact>;
        if (signal.aborted) return;
        if (!response.ok || body.data?.resumeDocumentId !== resumeDocumentId) {
          setError(body.error?.message ?? '无法生成删除预览。');
          return;
        }
        setImpact(body.data);
      } catch {
        if (!signal.aborted) setError('无法生成删除预览，请稍后重试。');
      }
    };
    // 避免开发模式的预检查挂载触发额外预览。
    queueMicrotask(() => {
      if (!signal.aborted) void preview();
    });
    return () => {
      controller.abort();
    };
  }, [endpoint, previewAttempt, resumeDocumentId]);

  /** 2、确认绑定预览摘要，同一范围重试复用幂等令牌，避免重复入队。 */
  const submitDeletion = async (): Promise<void> => {
    if (busy || impact?.resumeDocumentId !== resumeDocumentId || confirmation !== 'DELETE') return;
    setBusy(true);
    setChanged(false);
    setError(null);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: await mutationHeaders(),
        body: JSON.stringify({
          expectedImpactHash: impact.impactHash,
          confirmation,
          idempotencyToken: token,
        }),
      });
      const body = (await response.json()) as ApiEnvelope<{ readonly taskId: string }>;
      // 2.a、旧范围的授权不可沿用到新范围，更不能自动重发删除请求。
      if (response.status === 409 && body.error?.code === 'DELETION_IMPACT_CHANGED') {
        setImpact(null);
        setConfirmation('');
        setChanged(true);
        setPreviewAttempt((attempt) => attempt + 1);
        return;
      }
      if (!response.ok || !body.data?.taskId) {
        if (response.status === 404) {
          setImpact(null);
          setConfirmation('');
        }
        setError(body.error?.message ?? '无法创建删除任务。');
        return;
      }
      showToast('简历删除任务已创建。');
      onClose();
    } catch {
      setError('无法确认删除任务是否已创建，请稍后重试。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="delete-resume-heading"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <h2 id="delete-resume-heading">删除简历及关联数据</h2>
        <button
          type="button"
          className="button-close"
          aria-label="关闭删除预览"
          disabled={busy}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </header>
      {!impact && !error ? <p role="status">正在获取删除范围…</p> : null}
      {impact ? (
        <>
          <dl className={styles.counts}>
            {(Object.keys(countLabels) as (keyof typeof countLabels)[]).map((key) => (
              <div key={key}>
                <dt>{countLabels[key]}</dt>
                <dd>{impact.counts[key]}</dd>
              </div>
            ))}
          </dl>
          {impact.warnings.map((warning) => (
            <p className={styles.warning} key={warning}>
              {warning}
            </p>
          ))}
          {changed ? <p role="alert">删除范围已变化，请核对后重新输入 DELETE。</p> : null}
          <label>
            输入 DELETE 确认
            <input
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              value={confirmation}
              onChange={(event) => {
                setConfirmation(event.target.value);
              }}
            />
          </label>
        </>
      ) : null}
      {error ? (
        <p className="form-feedback error" role="alert">
          {error}
        </p>
      ) : null}
      <footer>
        <button type="button" className="button-secondary" disabled={busy} onClick={onClose}>
          取消
        </button>
        {!impact && error ? (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setPreviewAttempt((attempt) => attempt + 1);
            }}
          >
            重新预览
          </button>
        ) : (
          <button
            type="button"
            className="button-danger"
            disabled={!impact || busy || confirmation !== 'DELETE'}
            onClick={() => void submitDeletion()}
          >
            {busy ? '提交中…' : '创建删除任务'}
          </button>
        )}
      </footer>
    </dialog>
  );
}
