'use client';

import type { ReactElement, RefObject } from 'react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { mutationHeaders } from '../../src/client/csrf.js';
import { Icon } from '../components/ui-icon.js';
import styles from './job-score-action.module.css';
import { useToast } from '../components/toast-provider.js';

export function JobScoreAction({
  jobIds,
  profileVersionId,
  label = '评分',
  showHint = false,
}: Readonly<{
  jobIds: readonly string[];
  profileVersionId: string | undefined;
  label?: string;
  showHint?: boolean;
}>): ReactElement {
  const triggerReference = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const unavailableReason = !profileVersionId
    ? '请先导入或选择个人资料'
    : jobIds.length === 0
      ? '请先选择职位'
      : null;

  const score = async (mode: 'rules' | 'llm'): Promise<void> => {
    if (unavailableReason) return;
    setBusy(true);
    setOpen(false);
    try {
      const bulk = jobIds.length > 1;
      const response = await fetch(
        bulk ? '/api/jobs/match' : `/api/jobs/${jobIds[0] ?? ''}/match`,
        {
          method: 'POST',
          headers: await mutationHeaders(),
          body: JSON.stringify({
            ...(bulk ? { jobIds } : {}),
            profileVersionId,
            idempotencyToken: crypto.randomUUID(),
            mode,
          }),
        },
      );
      const body = (await response.json()) as { readonly error?: { readonly message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? '评分任务创建失败。');
      showToast(
        `已创建${jobIds.length > 1 ? '一个批量' : ''}${mode === 'llm' ? ' LLM 深度' : '规则'}评分任务，共 ${String(jobIds.length)} 个职位。`,
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : '评分任务创建失败。', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.action}>
      {unavailableReason ? (
        <button
          type="button"
          className={['button-secondary', styles.trigger].filter(Boolean).join(' ')}
          disabled
          title={unavailableReason}
        >
          <Icon name="score" />
          {label}
        </button>
      ) : (
        <>
          <button
            ref={triggerReference}
            type="button"
            className={['button-secondary', styles.trigger, busy ? 'is-busy' : undefined]
              .filter(Boolean)
              .join(' ')}
            aria-expanded={open}
            aria-controls={panelId}
            aria-haspopup="dialog"
            disabled={busy}
            onClick={() => {
              setOpen((current) => !current);
            }}
          >
            <Icon name="score" />
            {busy ? '提交中…' : label}
          </button>
          {open && (
            <ScorePanel
              triggerReference={triggerReference}
              setOpen={setOpen}
              panelId={panelId}
              busy={busy}
              score={score}
            />
          )}
        </>
      )}
      {showHint && unavailableReason ? (
        <span className={styles.hint}>{unavailableReason}</span>
      ) : null}
    </div>
  );
}

/** 仅展开时挂载浮层、测量位置和监听关闭事件，表格与独立职位页共享同一实现。 */
function ScorePanel({
  triggerReference,
  setOpen,
  panelId,
  busy,
  score,
}: {
  triggerReference: RefObject<HTMLButtonElement | null>;
  setOpen: (open: boolean) => void;
  panelId: string;
  busy: boolean;
  score: (mode: 'rules' | 'llm') => Promise<void>;
}): ReactElement {
  const panelReference = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trigger = triggerReference.current;
    const panel = panelReference.current;
    if (!trigger || !panel) return;
    const triggerBox = trigger.getBoundingClientRect();
    const panelBox = panel.getBoundingClientRect();
    const gap = 10;
    const margin = 12;
    const preferredLeft = triggerBox.right + gap;
    const left =
      preferredLeft + panelBox.width <= window.innerWidth - margin
        ? preferredLeft
        : Math.max(margin, triggerBox.left - panelBox.width - gap);
    const top = Math.min(
      Math.max(margin, triggerBox.top),
      Math.max(margin, window.innerHeight - panelBox.height - margin),
    );
    panel.style.left = `${String(left)}px`;
    panel.style.top = `${String(top)}px`;
  }, [triggerReference]);

  useEffect(() => {
    const closeOnPointer = (event: PointerEvent): void => {
      const target = event.target;
      if (
        target instanceof Node &&
        !triggerReference.current?.contains(target) &&
        !panelReference.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const closeOnKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerReference.current?.focus();
      }
    };
    const closeOnViewportChange = (): void => {
      setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnPointer);
    document.addEventListener('keydown', closeOnKey);
    window.addEventListener('resize', closeOnViewportChange);
    window.addEventListener('scroll', closeOnViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', closeOnPointer);
      document.removeEventListener('keydown', closeOnKey);
      window.removeEventListener('resize', closeOnViewportChange);
      window.removeEventListener('scroll', closeOnViewportChange, true);
    };
  }, [triggerReference, setOpen]);

  return createPortal(
    <div
      ref={panelReference}
      id={panelId}
      className={styles.popover}
      role="dialog"
      aria-label="选择评分方式"
    >
      <button type="button" onClick={() => void score('rules')} disabled={busy}>
        <Icon name="rules" size={20} />
        <span>
          <strong>规则评分</strong>
          <small>快速生成可解释的确定性分数</small>
        </span>
      </button>
      <button type="button" onClick={() => void score('llm')} disabled={busy}>
        <Icon name="sparkles" size={20} />
        <span>
          <strong>LLM 深度评分</strong>
          <small>职位理解、规则评分与求职建议</small>
        </span>
      </button>
    </div>,
    document.body,
  );
}
