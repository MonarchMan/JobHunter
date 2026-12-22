'use client';

import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { AiPromptService } from '@jobhunter/user/ai/prompts/index';
import type { AiSession } from '@jobhunter/user/ports/ai-sessions';
import { mutationHeaders } from '../../src/client/csrf.js';
import { useLeaveConfirmation } from '../components/use-leave-confirmation.js';
import { useToast } from '../components/toast-provider.js';
import { Icon } from '../components/ui-icon.js';
import styles from './ai-conversations.module.css';

type Prompts = ReturnType<AiPromptService['list']>;
type Role = AiSession['type'];
const labels = { interview: '模拟面试', chat: '日常对话' };
const leaveWarning = '提示词尚未保存，确定放弃修改吗？';

/** 读取或保存角色文本；失败时由编辑器保留当前草稿。 */
async function requestPrompts(options: RequestInit): Promise<Prompts> {
  const response = await fetch('/api/ai/prompts', options);
  const body = (await response.json()) as { data: Prompts; error?: { message: string } };
  if (!response.ok) throw new Error(body.error?.message ?? '提示词请求失败。');
  return body.data;
}

/** 一次只编辑一个全局角色，恢复默认和普通输入都在点击保存后生效。 */
export function AiPromptEditor({
  initialType,
  onReturn,
}: {
  readonly initialType: Role;
  readonly onReturn: () => void;
}): ReactElement {
  const [type, setType] = useState(initialType);
  const [prompts, setPrompts] = useState<Prompts | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const { showToast } = useToast();
  const current = prompts?.[type];
  const saved = current?.override ?? current?.fallback ?? '';
  const value = draft ?? saved;
  const dirty = value !== saved;
  useLeaveConfirmation(dirty, leaveWarning);

  useEffect(() => {
    heading.current?.focus();
    const controller = new AbortController();
    void requestPrompts({ signal: controller.signal, cache: 'no-store' })
      .then((data) => {
        if (!controller.signal.aborted) setPrompts(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('读取提示词失败，请重新打开。');
      });
    return () => {
      controller.abort();
    };
  }, []);

  /** 只有已确认丢弃或保存成功的草稿才能被其他类别替换。 */
  const canLeave = (): boolean => !saving && (!dirty || window.confirm(leaveWarning));
  const save = async (): Promise<void> => {
    if (!current || !dirty || !value.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      const updated = await requestPrompts({
        method: 'PATCH',
        headers: await mutationHeaders(),
        body: JSON.stringify({
          type,
          expected: current.override,
          override: value === current.fallback ? null : value,
        }),
      });
      setPrompts(updated);
      setDraft(null);
      showToast('提示词已保存。');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '保存提示词失败。');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={styles.conversation} aria-label="提示词管理">
      <header className={styles.threadHeading}>
        <h2 ref={heading} tabIndex={-1}>
          提示词管理
        </h2>
        <button
          type="button"
          className={styles.back}
          disabled={saving}
          onClick={() => {
            if (canLeave()) onReturn();
          }}
        >
          <Icon name="chevronLeft" size={15} />
          返回对话
        </button>
      </header>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {prompts && current ? (
        <div className={styles.promptEditor}>
          <div className={styles.roles} role="group" aria-label="提示词类别">
            {(['interview', 'chat'] as const).map((role) => (
              <button
                type="button"
                key={role}
                aria-pressed={type === role}
                disabled={saving}
                onClick={() => {
                  if (type === role || !canLeave()) return;
                  setType(role);
                  setDraft(null);
                  setError('');
                }}
              >
                {labels[role]}
              </button>
            ))}
          </div>
          <textarea
            key={type}
            value={value}
            aria-label={labels[type] + '提示词'}
            maxLength={prompts.limit}
            spellCheck={false}
            readOnly={saving}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
          <small className={styles.counter}>
            {value.length} / {prompts.limit}
          </small>
          <div className={styles.actions}>
            <button
              type="button"
              className="button-secondary"
              disabled={saving || value === current.fallback}
              onClick={() => {
                setDraft(current.fallback);
              }}
            >
              恢复默认
            </button>
            <button
              type="button"
              className="button-primary"
              disabled={saving || !dirty || !value.trim()}
              onClick={() => void save()}
            >
              {saving ? '保存中…' : '保存修改'}
            </button>
          </div>
        </div>
      ) : !error ? (
        <p className={styles.emptyMessages} role="status">
          正在读取提示词…
        </p>
      ) : null}
    </section>
  );
}
