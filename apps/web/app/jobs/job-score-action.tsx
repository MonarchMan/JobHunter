'use client';

import type { ReactElement } from 'react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { mutationHeaders } from '../../src/client/csrf.js';
import { startupControl } from '../../src/client/startup-clicks.js';
import { Icon } from '../components/ui-icon.js';
import styles from './job-score-action.module.css';
import { useToast } from '../components/toast-provider.js';

/** 每个评分入口只在展开时保存定位按钮，列表初始渲染不为每行创建弹层引用。 */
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
  const panelId = useId();
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [busy, setBusy] = useState(false);
  const unavailableReason = !profileVersionId
    ? '请先导入或选择个人资料'
    : jobIds.length === 0
      ? '请先选择职位'
      : null;

  const action = (
    <>
      <button
        {...startupControl}
        type="button"
        className={['button-secondary', styles.trigger, busy ? 'is-busy' : undefined]
          .filter(Boolean)
          .join(' ')}
        aria-expanded={trigger !== null}
        aria-controls={trigger ? panelId : undefined}
        aria-haspopup="dialog"
        title={unavailableReason ?? undefined}
        disabled={busy || Boolean(unavailableReason)}
        onClick={(event) => {
          const button = event.currentTarget;
          setTrigger((current) => (current ? null : button));
        }}
      >
        <Icon name="score" />
        {busy ? '提交中…' : label}
      </button>
      {trigger && !unavailableReason && (
        <ScorePanel
          trigger={trigger}
          setTrigger={setTrigger}
          panelId={panelId}
          jobIds={jobIds}
          profileVersionId={profileVersionId}
          setBusy={setBusy}
        />
      )}
    </>
  );
  if (!showHint) return action;
  return (
    <div className={styles.action}>
      {action}
      {unavailableReason ? <span className={styles.hint}>{unavailableReason}</span> : null}
    </div>
  );
}

/** 选择方式后立即关闭浮层，提交状态由仍挂载的按钮持有。 */
function ScorePanel({
  trigger,
  setTrigger,
  panelId,
  jobIds,
  profileVersionId,
  setBusy,
}: {
  trigger: HTMLButtonElement;
  setTrigger: (target: null) => void;
  panelId: string;
  jobIds: readonly string[];
  profileVersionId: string | undefined;
  setBusy: (busy: boolean) => void;
}): ReactElement {
  const { showToast } = useToast();
  const score = async (mode: 'rules' | 'llm'): Promise<void> => {
    setBusy(true);
    setTrigger(null);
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

  const panelReference = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = panelReference.current;
    if (!panel) return;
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
    // 浮层挂在 body 末尾，打开时主动进入选项，避免 Tab 先走完表格和分页。
    panel.querySelector('button')?.focus({ preventScroll: true });
  }, [trigger]);

  useEffect(() => {
    const closeOnPointer = (event: PointerEvent): void => {
      const target = event.target;
      if (
        target instanceof Node &&
        !trigger.contains(target) &&
        !panelReference.current?.contains(target)
      ) {
        setTrigger(null);
      }
    };
    const closeOnKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setTrigger(null);
        trigger.focus();
      }
    };
    const closeOnViewportChange = (): void => {
      setTrigger(null);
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
  }, [trigger, setTrigger]);

  return createPortal(
    <div
      ref={panelReference}
      id={panelId}
      className={styles.popover}
      role="dialog"
      aria-label="选择评分方式"
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const panel = event.currentTarget;
        const boundary = event.shiftKey ? panel.firstElementChild : panel.lastElementChild;
        if (event.target !== boundary) return;
        // 反向退出停在触发按钮，正向退出按触发按钮所在位置继续原生 Tab 顺序。
        if (event.shiftKey) event.preventDefault();
        trigger.focus({ preventScroll: true });
        setTrigger(null);
      }}
    >
      <button type="button" onClick={() => void score('rules')}>
        <Icon name="rules" size={20} />
        <span>
          <strong>规则评分</strong>
          <small>快速生成可解释的确定性分数</small>
        </span>
      </button>
      <button type="button" onClick={() => void score('llm')}>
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
