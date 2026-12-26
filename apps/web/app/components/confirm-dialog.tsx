'use client';

import { useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Icon } from './ui-icon.js';
import styles from './confirm-dialog.module.css';

/** 仅在需要确认时挂载。业务操作成功或用户取消后关闭，失败时保留现场供重试。 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  busyLabel = '正在处理…',
  danger = false,
  returnFocusTo,
  onConfirm,
  onClose,
}: Readonly<{
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busyLabel?: string;
  danger?: boolean;
  returnFocusTo: HTMLElement | null;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}>): ReactElement {
  const titleId = useId();
  const descriptionId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 1、原生模态层隔离背景交互，初始焦点落在取消按钮上，避免回车误确认。
  useLayoutEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    cancel.current?.focus();
    return () => {
      panel?.close();
      returnFocusTo?.focus({ preventScroll: true });
    };
  }, [returnFocusTo]);
  useLayoutEffect(() => {
    if (error) cancel.current?.focus();
  }, [error]);

  /** 2、同步锁覆盖按钮禁用前的重复点击，只有失败才允许在同一弹窗重试。 */
  const confirm = async (): Promise<void> => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (caught) {
      submitting.current = false;
      setBusy(false);
      setError(
        caught instanceof Error && !(caught instanceof TypeError || caught instanceof SyntaxError)
          ? caught.message
          : '操作失败，请稍后重试。',
      );
      return;
    }
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        if (!submitting.current) onClose();
      }}
    >
      <header>
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          className="button-close"
          aria-label="关闭"
          disabled={busy}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </header>
      <div id={descriptionId} className={styles.description}>
        {children}
      </div>
      {error && (
        <p className="form-feedback error" role="alert">
          {error}
        </p>
      )}
      <footer>
        <button
          ref={cancel}
          type="button"
          className="button-secondary"
          disabled={busy}
          onClick={onClose}
        >
          取消
        </button>
        <button
          type="button"
          className={danger ? 'button-danger' : 'button-primary'}
          disabled={busy}
          aria-busy={busy}
          onClick={() => void confirm()}
        >
          {busy ? busyLabel : confirmLabel}
        </button>
      </footer>
    </dialog>
  );
}
