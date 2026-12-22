'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import type { AiSessionService } from '@jobhunter/user/ai/service';
import { mutationHeaders } from '../../src/client/csrf.js';
import { SelectField } from '../components/forms/select-field.js';
import { Icon } from '../components/ui-icon.js';
import { readReplyStream } from './reply-stream.js';
import { AiPromptEditor } from './ai-prompt-editor.js';
import styles from './ai-conversations.module.css';

type Detail = ReturnType<AiSessionService['detail']>;
type Message = Detail['messages'][number];

/** 通用会话界面；回复由当前发送请求执行，刷新只读取已提交消息。 */
export function AiConversations({
  sessions,
  projects,
}: {
  readonly sessions: ReturnType<AiSessionService['list']>;
  readonly projects: ReturnType<AiSessionService['projects']>;
}): ReactElement {
  const [items, setItems] = useState(sessions);
  const [selected, setSelected] = useState(sessions[0]?.id ?? '');
  const [detail, setDetail] = useState<Detail | null>(null);
  const [title, setTitle] = useState('模拟面试');
  const [type, setType] = useState<'interview' | 'chat'>('interview');
  const [project, setProject] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [generation, setGeneration] = useState<AbortController | null>(null);
  // 离开页面时终止本页拥有的请求，其他窗口的生成不受影响。
  useEffect(() => () => generation?.abort(), [generation]);
  const [editing, setEditing] = useState<string | null>(null);
  const [edited, setEdited] = useState('');
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null);
  // 折叠初值只取决于服务端会话；窄屏样式在水合前即可保留对话空间。
  const [settingsOpen, setSettingsOpen] = useState(sessions.length === 0);
  const settingsToggle = useRef<HTMLButtonElement>(null);
  const promptButton = useRef<HTMLButtonElement>(null);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const messagesRef = useRef<HTMLOListElement>(null);
  const stickToBottom = useRef(true);
  const wasFullscreen = useRef(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [promptType, setPromptType] = useState<Detail['session']['type'] | null>(null);
  const returnPosition = useRef<{ scroll: number; expanded: boolean } | null>(null);
  // 编辑器使用同一工作区；对话重新可见后再恢复阅读位置，避免布局变化截断滚动。
  useLayoutEffect(() => {
    if (promptType || !returnPosition.current) return;
    promptButton.current?.focus({ preventScroll: true });
    window.scrollTo({ top: returnPosition.current.scroll, behavior: 'instant' });
    returnPosition.current = null;
  }, [promptType]);
  // 1、全屏时锁定页面滚动并监听 Escape；退出后把焦点还给全屏按钮。
  useEffect(() => {
    if (!fullscreen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      setFullscreen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [fullscreen]);
  useLayoutEffect(() => {
    if (wasFullscreen.current && !fullscreen)
      fullscreenButton.current?.focus({ preventScroll: true });
    wasFullscreen.current = fullscreen;
  }, [fullscreen]);
  const selection = useRef(selected);
  const latestLoad = useRef(0);
  const loaded = detail?.session.id === selected;
  const last = detail?.messages.at(-1);
  const pending = detail?.messages.some((message) => message.status === 'pending') ?? false;
  // 1、回复追加时保持在最新消息；用户向上阅读历史时保留当前阅读位置。
  useLayoutEffect(() => {
    const messages = messagesRef.current;
    if (!messages || !stickToBottom.current) return;
    messages.scrollTop = messages.scrollHeight;
  }, [detail?.session.id, detail?.messages.length, last?.id, draft?.id, draft?.text]);
  /** 响应只写入当前会话，旧请求和已取消的轮询不能覆盖新消息。 */
  const load = async (id: string, signal?: AbortSignal): Promise<Detail | undefined> => {
    const request = ++latestLoad.current;
    const response = await fetch(`/api/ai/sessions/${id}`, { signal: signal ?? null });
    const body = (await response.json()) as { data: Detail; error?: { message: string } };
    if (!response.ok) throw new Error(body.error?.message ?? '读取会话失败。');
    if (request !== latestLoad.current || selection.current !== id || signal?.aborted) return;
    setDetail(body.data);
    setError((previous) => (previous === '读取会话失败。' ? '' : previous));
    return body.data;
  };
  useEffect(() => {
    if (!selected || busy) return;
    let request: AbortController | undefined;
    let timer: number | undefined;
    // 1、保存操作自行读取新消息，空闲会话无需持续重读整个对话。
    const schedule = (): void => {
      if (!document.hidden)
        timer = window.setTimeout(() => void refresh(), !loaded || pending ? 2_000 : 30_000);
    };
    async function refresh(): Promise<void> {
      if (document.hidden) return;
      const controller = new AbortController();
      request = controller;
      try {
        await load(selected, controller.signal);
      } catch {
        if (!controller.signal.aborted) setError('读取会话失败。');
      }
      if (!controller.signal.aborted) schedule();
    }
    // 2、隐藏时只中止后台读取，回来时主动核对其他窗口的编辑与回复进度。
    const stop = (): void => {
      request?.abort();
      window.clearTimeout(timer);
    };
    const onVisibilityChange = (): void => {
      stop();
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (loaded) schedule();
    else void refresh();
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stop();
    };
  }, [selected, loaded, pending, busy]);
  const mutate = async (url: string, method: string, value: unknown): Promise<unknown> => {
    const response = await fetch(url, {
      method,
      headers: await mutationHeaders(),
      body: JSON.stringify(value),
    });
    const body = (await response.json()) as { data: unknown; error?: { message: string } };
    if (!response.ok) throw new Error(body.error?.message ?? '操作失败。');
    return body.data;
  };
  const action = (operation: () => Promise<void>): void => {
    setBusy(true);
    setError('');
    void operation()
      .catch((failure: unknown) => {
        setError(failure instanceof Error ? failure.message : '操作失败。');
      })
      .finally(() => {
        setBusy(false);
      });
  };
  /** 当前页面始终支持 SSE，具体响应以本次发送时服务端读取的偏好为准。 */
  const sendReply = async (retry?: Message): Promise<void> => {
    const sessionId = selected;
    const controller = new AbortController();
    stickToBottom.current = true;
    setGeneration(controller);
    const payload = retry
      ? { retryMessageId: retry.id, expectedUpdatedAt: retry.updatedAt }
      : { content: text };
    const accepted = (): void => {
      if (!retry) setText('');
    };
    try {
      const response = await fetch(`/api/ai/sessions/${sessionId}`, {
        method: 'POST',
        signal: controller.signal,
        headers: await mutationHeaders(),
        body: JSON.stringify({ ...payload, stream: true }),
      });
      if (!response.ok) {
        const body = (await response.json()) as { error?: { message: string; messageId?: string } };
        if (body.error?.messageId) accepted();
        throw new Error(body.error?.message ?? '发送失败。');
      }
      if (response.headers.get('content-type')?.includes('text/event-stream')) {
        await readReplyStream(
          response,
          async () => {
            accepted();
            await load(sessionId);
          },
          (id, text) => {
            if (!controller.signal.aborted) setDraft({ id, text });
          },
        );
      } else if (response.headers.get('content-type')?.includes('application/json')) {
        await response.json();
        accepted();
      } else throw new Error('无法识别回复格式。');
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      // 终止事件缺失、读流失败和正常结束都回到数据库状态。
      setGeneration(null);
      setDraft(null);
      const updated = await load(sessionId);
      // 非流式停止或首帧前断线时，只有确认原回答已保存才清空输入框。
      if (
        !retry &&
        updated?.messages.some(
          (message) =>
            message.role === 'user' &&
            message.sequence > (last?.sequence ?? 0) &&
            message.content === text.trim(),
        )
      )
        accepted();
    }
  };
  const messageText = (message: Message): string => {
    const content =
      message.status === 'pending' && draft?.id === message.id ? draft.text : message.content;
    if (content.length > 0) return content;
    return {
      pending: '正在生成…',
      failed: '生成失败。',
      cancelled: '本次生成已取消。',
      completed: '',
    }[message.status];
  };
  return (
    <section className={styles.workspace} aria-label="AI 会话">
      <aside className={styles.settings} aria-labelledby="ai-settings-title" inert={fullscreen}>
        <h2 className={styles.settingsTitle} id="ai-settings-title">
          <span className={styles.desktopTitle}>会话设置</span>
          <button
            type="button"
            className={styles.settingsToggle}
            ref={settingsToggle}
            aria-expanded={settingsOpen}
            aria-controls="ai-settings-fields"
            onClick={() => {
              setSettingsOpen((open) => !open);
            }}
          >
            会话设置
            <Icon name={settingsOpen ? 'chevronUp' : 'chevronDown'} size={16} />
          </button>
        </h2>
        <div id="ai-settings-fields" className={styles.settingsFields} data-open={settingsOpen}>
          <form
            className={styles.createForm}
            onSubmit={(event) => {
              event.preventDefault();
              action(async () => {
                const linkedProject = projects.find(
                  (item) => `${item.profileId}:${item.projectId}` === project,
                );
                const created = (await mutate('/api/ai/sessions', 'POST', {
                  title,
                  type,
                  ...(linkedProject
                    ? { profileId: linkedProject.profileId, projectId: linkedProject.projectId }
                    : {}),
                })) as Detail['session'];
                setItems((previous) => [created, ...previous]);
                selection.current = created.id;
                setDetail(null);
                setEditing(null);
                setText('');
                setSelected(created.id);
                // 窄屏新建成功后将焦点移至折叠按钮，避免焦点留在收起的表单中。
                if (settingsToggle.current?.getClientRects().length) settingsToggle.current.focus();
                setSettingsOpen(false);
              });
            }}
          >
            <label>
              会话名称
              <input
                value={title}
                disabled={busy || !!promptType}
                onChange={(event) => {
                  setTitle(event.target.value);
                }}
                required
                maxLength={160}
              />
            </label>
            <div className={styles.field}>
              <span>会话类别</span>
              <SelectField
                name="sessionType"
                label="会话类别"
                value={type}
                disabled={busy || !!promptType}
                onValueChange={(value) => {
                  setType(value as typeof type);
                }}
                options={[
                  { value: 'interview', label: '模拟面试' },
                  { value: 'chat', label: '日常对话' },
                ]}
              />
            </div>
            <div className={styles.field}>
              <span>关联项目（可选）</span>
              <SelectField
                name="project"
                label="关联项目（可选）"
                value={project}
                disabled={busy || !!promptType}
                onValueChange={setProject}
                options={[
                  { value: '', label: '不关联项目' },
                  ...projects.map((item) => ({
                    value: `${item.profileId}:${item.projectId}`,
                    label: item.name,
                  })),
                ]}
              />
            </div>
            <button className="button-primary" disabled={busy || !!promptType || !title.trim()}>
              <Icon name="plus" size={16} />
              新建会话
            </button>
          </form>
          {items.length ? (
            <div className={styles.sessionPicker}>
              <span>选择会话</span>
              <SelectField
                name="session"
                label="选择会话"
                value={selected}
                disabled={busy || !!promptType}
                onValueChange={(id) => {
                  selection.current = id;
                  setDetail(null);
                  setEditing(null);
                  setEdited('');
                  setDraft(null);
                  setText('');
                  setError('');
                  stickToBottom.current = true;
                  setSelected(id);
                }}
                options={[
                  { value: '', label: '请选择' },
                  ...items.map((session) => ({ value: session.id, label: session.title })),
                ]}
              />
            </div>
          ) : null}
          <button
            type="button"
            ref={promptButton}
            className={styles.promptButton}
            disabled={busy || !!promptType}
            aria-expanded={!!promptType}
            onClick={() => {
              returnPosition.current = { scroll: window.scrollY, expanded: settingsOpen };
              setPromptType(items.find((item) => item.id === selected)?.type ?? type);
              setSettingsOpen(false);
            }}
          >
            <Icon name="sliders" size={17} />
            提示词管理
            <Icon name="chevronRight" size={16} />
          </button>
        </div>
      </aside>
      {promptType && (
        <AiPromptEditor
          initialType={promptType}
          onReturn={() => {
            setSettingsOpen(returnPosition.current?.expanded ?? false);
            setPromptType(null);
          }}
        />
      )}
      <div
        className={[styles.conversation, fullscreen ? styles.fullscreen : '']
          .filter(Boolean)
          .join(' ')}
        hidden={!!promptType}
      >
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        {detail?.session.id === selected ? (
          <>
            <header className={styles.threadHeading}>
              <span className={styles.threadIcon}>
                <Icon name="interview" size={19} />
              </span>
              <h2>{detail.session.title}</h2>
              <button
                type="button"
                ref={fullscreenButton}
                className={styles.fullscreenButton}
                aria-label={fullscreen ? '退出全屏' : '进入全屏'}
                title={fullscreen ? '退出全屏' : '进入全屏'}
                aria-pressed={fullscreen}
                onClick={() => {
                  setFullscreen((open) => !open);
                }}
              >
                <Icon name="expand" size={18} />
              </button>
            </header>
            <ol
              ref={messagesRef}
              aria-label="对话消息"
              className={styles.messages}
              onScroll={(event) => {
                const messages = event.currentTarget;
                stickToBottom.current =
                  messages.scrollHeight - messages.scrollTop - messages.clientHeight < 48;
              }}
            >
              {detail.messages.map((message) => (
                <li
                  key={message.id}
                  className={message.role === 'user' ? styles.userMessage : styles.assistantMessage}
                >
                  {editing === message.id ? (
                    <form
                      className={styles.messageForm}
                      onSubmit={(event) => {
                        event.preventDefault();
                        action(async () => {
                          await mutate(`/api/ai/sessions/${selected}`, 'PATCH', {
                            messageId: message.id,
                            content: edited,
                            expectedUpdatedAt: message.updatedAt,
                          });
                          setEditing(null);
                          await load(selected);
                        });
                      }}
                    >
                      <label>
                        修改回答
                        <textarea
                          value={edited}
                          disabled={busy}
                          onChange={(event) => {
                            setEdited(event.target.value);
                          }}
                          required
                          maxLength={20000}
                          rows={4}
                        />
                      </label>
                      <div className={styles.actions}>
                        <button className="button-primary" disabled={busy || !edited.trim()}>
                          保存回答
                        </button>
                        <button
                          type="button"
                          className="button-secondary"
                          disabled={busy}
                          onClick={() => {
                            setEditing(null);
                          }}
                        >
                          取消修改
                        </button>
                      </div>
                    </form>
                  ) : (
                    <p className={styles.messageText}>{messageText(message)}</p>
                  )}
                  {message.role === 'assistant' &&
                  message.id === last?.id &&
                  (message.status === 'failed' || message.status === 'cancelled') ? (
                    <button
                      type="button"
                      className={styles.edit}
                      disabled={busy || editing !== null}
                      onClick={() => {
                        action(() => sendReply(message));
                      }}
                    >
                      重新生成
                    </button>
                  ) : null}
                  {message.role === 'user' && editing !== message.id ? (
                    <button
                      type="button"
                      className={styles.edit}
                      disabled={busy}
                      onClick={() => {
                        setEditing(message.id);
                        setEdited(message.content);
                      }}
                    >
                      <Icon name="edit" size={14} />
                      修改回答
                    </button>
                  ) : null}
                </li>
              ))}
            </ol>
            {detail.messages.length === 0 ? <p className={styles.emptyMessages}>暂无消息</p> : null}
            <form
              className={styles.composer}
              onSubmit={(event) => {
                event.preventDefault();
                action(async () => {
                  await sendReply();
                });
              }}
            >
              <div className={styles.composerField}>
                <textarea
                  aria-label="消息"
                  value={text}
                  disabled={busy}
                  onChange={(event) => {
                    setText(event.target.value);
                  }}
                  maxLength={20000}
                  required
                  rows={2}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing)
                      return;
                    event.preventDefault();
                    if (busy || pending || !text.trim()) return;
                    action(async () => {
                      await sendReply();
                    });
                  }}
                />
                {generation ? (
                  <button
                    type="button"
                    className="button-muted"
                    onClick={() => {
                      setDraft(null);
                      generation.abort();
                    }}
                  >
                    停止生成
                  </button>
                ) : (
                  <button className="button-primary" disabled={busy || !text.trim() || pending}>
                    发送
                  </button>
                )}
              </div>
            </form>
          </>
        ) : !error ? (
          <div className={styles.emptyThread} role="status">
            <span className={styles.emptyIcon}>
              <Icon name="interview" size={28} />
            </span>
            <p>{selected ? '正在读取会话…' : items.length ? '请选择历史会话' : '尚无会话'}</p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
