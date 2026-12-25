'use client';

import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { AiPromptService } from '@jobhunter/user/ai/prompts/index';
import { mutationHeaders } from '../../src/client/csrf.js';
import { useLeaveConfirmation } from '../components/use-leave-confirmation.js';
import { useToast } from '../components/toast-provider.js';
import { Icon } from '../components/ui-icon.js';
import styles from './ai-conversations.module.css';

export type Prompts = ReturnType<AiPromptService['list']>;
type Role = Prompts['items'][number];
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
  initialId,
  onChange,
  onReturn,
}: {
  readonly initialId: string;
  readonly onChange: (data: Prompts) => void;
  readonly onReturn: () => void;
}): ReactElement {
  const [id, setId] = useState(initialId);
  const [name, setName] = useState<string | null>(null);
  const [prompts, setPrompts] = useState<Prompts | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const { showToast } = useToast();
  const current = prompts?.items.find((item) => item.id === id);
  const title = name ?? current?.name ?? '';
  const value = draft ?? current?.body ?? '';
  const dirty = value !== (current?.body ?? '') || title !== (current?.name ?? '');
  useLeaveConfirmation(dirty, leaveWarning);

  useEffect(() => {
    const controller = new AbortController();
    // 同一轮挂载若被撤销（包括开发模式的重复挂载），不发出随即会被取消的 GET。
    async function read(): Promise<void> {
      try {
        await Promise.resolve();
        controller.signal.throwIfAborted();
        const pending = requestPrompts({ signal: controller.signal, cache: 'no-store' });
        heading.current?.focus();
        const data = await pending;
        if (controller.signal.aborted) return;
        setPrompts(data);
        onChange(data);
        if (!data.items.some((item) => item.id === initialId)) setId(data.items[0]?.id ?? '');
      } catch {
        if (!controller.signal.aborted) setError('读取提示词失败，请重新打开。');
      }
    }
    void read();
    return () => {
      controller.abort();
    };
  }, [initialId, onChange]);

  /** 只有已确认丢弃或保存成功的草稿才能被其他类别替换。 */
  const canLeave = (): boolean => !saving && (!dirty || window.confirm(leaveWarning));
  const select = (next?: Role, copy = false): void => {
    setId(copy ? '' : (next?.id ?? ''));
    setName(copy ? (next?.name ?? '') + ' 副本' : null);
    setDraft(copy ? (next?.body ?? null) : null);
    setError('');
  };
  const save = async (action: 'save' | 'delete' | 'default'): Promise<void> => {
    if (saving || !prompts) return;
    if (action === 'delete' && !window.confirm('删除该提示词？')) return;
    setSaving(true);
    setError('');
    try {
      const patch =
        action === 'save'
          ? {
              action: current ? 'save' : 'create',
              name: title,
              body: value,
              ...(current ? { id, expected: current.expected } : {}),
            }
          : action === 'delete'
            ? { action, id, expected: current?.expected }
            : { action, id };
      const updated = await requestPrompts({
        method: 'PATCH',
        headers: await mutationHeaders(),
        body: JSON.stringify(patch),
      });
      setPrompts(updated);
      onChange(updated);
      select(
        (current
          ? updated.items.find((x) => x.id === id)
          : updated.items.find((x) => !prompts.items.some((old) => old.id === x.id))) ??
          updated.items[0],
      );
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
      {prompts ? (
        <div className={styles.promptEditor}>
          <div className={styles.roles} role="group" aria-label="提示词类别">
            {prompts.items.map((item) => (
              <button
                type="button"
                key={item.id}
                aria-pressed={id === item.id}
                disabled={saving}
                onClick={() => {
                  if (id !== item.id && canLeave()) select(item);
                }}
              >
                {item.name}
              </button>
            ))}
            <button
              aria-label="新增提示词"
              disabled={saving}
              onClick={() => {
                if (canLeave()) select();
              }}
            >
              <Icon name="plus" size={16} />
            </button>
          </div>
          {prompts.invalid.length > 0 && (
            <p role="alert">格式错误或 UUID 重复：{prompts.invalid.join('、')}</p>
          )}
          <input
            aria-label="提示词名称"
            placeholder="提示词名称"
            maxLength={80}
            disabled={saving}
            value={title}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
          <textarea
            key={id}
            value={value}
            aria-label={(current?.name ?? '新') + '提示词'}
            maxLength={8000}
            spellCheck={false}
            readOnly={saving}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
          <small className={styles.counter}>
            {value.length} / {8000}
          </small>
          <div className={styles.actions}>
            {current && (
              <>
                <button
                  className={`button-secondary ${styles.promptAction ?? ''}`}
                  disabled={saving || dirty}
                  onClick={() => {
                    select(current, true);
                  }}
                >
                  复制
                </button>
                <button
                  className={`button-secondary ${styles.promptAction ?? ''}`}
                  disabled={saving || dirty || prompts.defaultId === id}
                  onClick={() => void save('default')}
                >
                  {prompts.defaultId === id ? '默认角色' : '设为默认'}
                </button>
                {current.fallback ? (
                  <button
                    className={`button-secondary ${styles.promptAction ?? ''}`}
                    disabled={saving || value === current.fallback}
                    onClick={() => {
                      setDraft(current.fallback);
                    }}
                  >
                    恢复默认
                  </button>
                ) : (
                  <button
                    className="button-secondary"
                    disabled={saving || dirty || prompts.defaultId === id}
                    onClick={() => void save('delete')}
                  >
                    删除
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              className="button-primary"
              disabled={saving || !dirty || !value.trim() || !title.trim()}
              onClick={() => void save('save')}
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
