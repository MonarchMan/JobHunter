'use client';

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type RefObject,
} from 'react';
import type { AiReplyReceipt, AiSessionService } from '@jobhunter/user/ai/service';
import { mutationHeaders } from '../../src/client/csrf.js';
import { SelectField } from '../components/forms/select-field.js';
import { Icon } from '../components/ui-icon.js';
import { createReplyDraft, readReplyStream } from './reply-stream.js';
import {
  mutate,
  readDetail,
  readLatest,
  type ConversationDetail as Detail,
  type Roles,
  type SessionRead,
} from './ai-workspace.js';
import styles from './ai-conversations.module.css';

type Message = Detail['messages'][number];
// 常规对话区高度上限 44rem，十二条单行消息也足够填满视口。
const firstVisibleRows = 12;
const placeholders = {
  pending: '正在生成…',
  failed: '生成失败。',
  cancelled: '本次生成已取消。',
  completed: '',
};

/** 只有生成中的气泡订阅草稿。浏览器完成换行后再跟随高度变化，避免每段正文强制布局。 */
function PendingReply({
  id,
  draft,
  follow,
}: {
  id: string;
  draft: ReturnType<typeof createReplyDraft>;
  follow: RefObject<boolean>;
}): ReactElement {
  const item = useRef<HTMLLIElement>(null);
  const current = useSyncExternalStore(draft.subscribe, draft.snapshot, draft.snapshot);
  useLayoutEffect(() => {
    const element = item.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const list = element.parentElement;
      if (follow.current && list) list.scrollTop = list.scrollHeight;
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [follow]);
  return (
    <li ref={item} className={styles.assistantMessage}>
      <p className={styles.messageText}>
        {(current?.id === id && current.text) || placeholders.pending}
      </p>
    </li>
  );
}

/** 复用未改变的历史气泡，复制只取已持久化的正文。 */
const MessageBubble = memo(function MessageBubble({
  message,
  disabled,
  onEdit,
  onError,
  onRetry,
}: {
  message: Message;
  disabled: boolean;
  onEdit: (message: Message) => void;
  onError: (reason: string) => void;
  onRetry: (() => void) | undefined;
}): ReactElement {
  return (
    <li className={message.role === 'user' ? styles.userMessage : styles.assistantMessage}>
      <p className={styles.messageText}>{message.content || placeholders[message.status]}</p>
      {message.content && (
        <button
          type="button"
          className={styles.copyMessage}
          aria-label="复制"
          title="复制"
          onClick={() =>
            void navigator.clipboard.writeText(message.content).catch(() => {
              onError('复制失败。');
            })
          }
        />
      )}
      {message.role === 'user' && (
        <button
          type="button"
          className={styles.editMessage}
          aria-label="修改回答"
          title="修改回答"
          disabled={disabled}
          onClick={() => {
            onEdit(message);
          }}
        />
      )}
      {onRetry && (
        <button
          type="button"
          aria-label="重新生成"
          title="重新生成"
          disabled={disabled}
          onClick={onRetry}
        >
          <Icon name="refresh" size={14} />
        </button>
      )}
    </li>
  );
});

/** 复用整段消息。只有编辑或可重试时才传入依赖当前会话状态的回调。 */
const HistoryRows = memo(function HistoryRows({
  messages,
  busy,
  editing,
  onEdit,
  onError,
  onRetry,
  renderEdit,
}: {
  messages: Detail['messages'];
  busy: boolean;
  editing: string | null;
  onEdit: (message: Message) => void;
  onError: (reason: string) => void;
  onRetry: (() => void) | undefined;
  renderEdit: ((message: Message) => ReactElement) | undefined;
}): ReactElement[] {
  return messages.map((message) =>
    editing === message.id ? (
      <li key={message.id} className={styles.userMessage}>
        {renderEdit?.(message)}
      </li>
    ) : (
      <MessageBubble
        key={message.id}
        message={message}
        disabled={busy || (message.role === 'assistant' && editing !== null)}
        onEdit={onEdit}
        onError={onError}
        onRetry={message === messages.at(-1) ? onRetry : undefined}
      />
    ),
  );
});

/** 轮询只返回最新一页。回复完成不一定更新会话时间，须逐条核对消息版本及超时状态。 */
function mergeLatest(previous: Detail | null, latest: Detail): Detail {
  if (previous?.session.id !== latest.session.id) return latest;
  const first = latest.messages[0]?.sequence;
  const offset = previous.messages.length - latest.messages.length;
  if (
    previous.session.updatedAt === latest.session.updatedAt &&
    offset >= 0 &&
    (offset === 0 || (first ?? 0) > 1) &&
    latest.messages.every((message, index) => {
      const old = previous.messages[offset + index];
      return (
        old?.id === message.id &&
        old.updatedAt === message.updatedAt &&
        old.status === message.status &&
        old.content === message.content
      );
    })
  )
    return previous;
  if (!first || first <= 1) return latest;
  return {
    ...latest,
    messages: [...previous.messages.filter((m) => m.sequence < first), ...latest.messages],
  };
}

/** 只合并与已知会话版本衔接的尾部；保留用户已向上加载的旧消息。 */
function acceptReceipt(current: Detail | null, receipt: AiReplyReceipt): Detail | null {
  const first = receipt.messages[0];
  if (!first) return null;
  if (receipt.previousUpdatedAt === null) {
    return !current && first.sequence === 1
      ? { session: receipt.session, messages: receipt.messages }
      : null;
  }
  if (
    current?.session.id !== receipt.session.id ||
    current.session.updatedAt !== receipt.previousUpdatedAt
  )
    return null;
  const previous = current.messages.at(-1);
  if ((previous?.sequence ?? 0) + 1 < first.sequence) return null;
  return {
    session: receipt.session,
    messages: [
      ...current.messages.filter((item) => item.sequence < first.sequence),
      ...receipt.messages,
    ],
  };
}

/** 每个对话拥有独立的请求、输入、编辑和滚动位置。隐藏时停止轮询。 */
export const ConversationThread = memo(function ConversationThread({
  threadKey,
  takeRead,
  session,
  initialDetail,
  active,
  retainHistory,
  roles,
  projects,
  initialProject,
  created,
  report,
  onFullscreen,
}: {
  threadKey: string;
  takeRead: (id: string) => SessionRead | undefined;
  session: Detail['session'] | null;
  initialDetail: Detail | null;
  active: boolean;
  retainHistory: boolean;
  roles: Roles;
  projects: ReturnType<AiSessionService['projects']>;
  initialProject: string;
  created: (key: string, session: Detail['session']) => void;
  report: (key: string, busy: boolean, keep: boolean, result?: string) => void;
  onFullscreen: (full: boolean) => void;
}): ReactElement | null {
  const selected = session?.id ?? '';
  const [selectedProject, setProject] = useState(initialProject);
  const project = projects.some((p) => p.id === selectedProject) ? selectedProject : '';
  const [choice, setChoice] = useState('');
  const promptId = choice || roles.defaultId;
  const [detail, setDetail] = useState<Detail | null>(initialDetail);
  const distanceFromEnd = useRef(0);
  const scroll = useRef(0);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [generation, setGeneration] = useState<AbortController | null>(null);
  // 离开页面时终止本页拥有的请求，其他窗口的生成不受影响。
  useEffect(() => () => generation?.abort(), [generation]);
  const [editing, setEditing] = useState<string | null>(null);
  const [edited, setEdited] = useState('');
  const [draft] = useState(createReplyDraft);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const messagesRef = useRef<HTMLOListElement>(null);
  const stickToBottom = useRef(true);
  const wasFullscreen = useRef(false);
  const [fullscreen, setFullscreen] = useState(false);

  const retain = !!text || !!editing || !!error;
  // 新视图的默认状态已在侧栏中，只有状态变化才需要重新计算保留的会话。
  const reported = useRef({ busy: false, retain: false });
  useLayoutEffect(() => {
    if (reported.current.busy === busy && reported.current.retain === retain) return;
    reported.current = { busy, retain };
    report(threadKey, busy, retain);
  }, [busy, retain, report, threadKey]);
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
    if (fullscreen === wasFullscreen.current) return;
    onFullscreen(fullscreen);
    if (!fullscreen) fullscreenButton.current?.focus({ preventScroll: true });
    wasFullscreen.current = fullscreen;
  }, [fullscreen, onFullscreen]);
  const selection = useRef(selected);
  const latestLoad = useRef(0);
  const loaded = detail?.session.id === selected;
  // 首屏已带完整列表。首次切换到长会话时，先绘制覆盖视口的最近消息。
  const [recentOnly, setRecentOnly] = useState(false);
  const last = detail?.messages.at(-1);
  // 每轮只有末条助手消息可以生成。将占位与历史分开，流式正文变化不遍历历史。
  const pending = last?.status === 'pending';
  const messages = detail?.messages;
  const history = useMemo(() => {
    const rows = (pending ? messages?.slice(0, -1) : messages) ?? [];
    return recentOnly ? rows.slice(-firstVisibleRows) : rows;
  }, [messages, pending, recentOnly]);
  /** 补入历史前记录视口上沿到列表末尾的距离。浏览器若已自动锚定，不能再累加高度差。 */
  function rememberPosition(): void {
    const list = messagesRef.current;
    if (list) distanceFromEnd.current = list.scrollHeight - list.scrollTop;
  }
  useEffect(() => {
    if (!active || !recentOnly) return;
    const expand = (): void => {
      // 用户在补齐前已经向上滚动时，沿用历史分页的位置补偿。
      if (!stickToBottom.current) rememberPosition();
      setRecentOnly(false);
    };
    // 先让浏览器绘制末段，再用下一帧补齐同一页，期间不额外读取数据。
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(expand);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [active, recentOnly]);
  // 1、回复追加时保持在最新消息；用户向上阅读历史时保留当前阅读位置。
  useLayoutEffect(() => {
    const messages = messagesRef.current;
    if (!messages || !active) return;
    if (distanceFromEnd.current) {
      messages.scrollTop = messages.scrollHeight - distanceFromEnd.current;
      distanceFromEnd.current = 0;
      return;
    }
    // 首次显示须在同一帧完成定位，避免切换时先显示历史顶部。
    messages.scrollTop = stickToBottom.current ? messages.scrollHeight : scroll.current;
  }, [active, detail?.session.id, history.length, last?.id, last?.updatedAt]);
  /** 响应只写入当前会话，旧请求和已取消的轮询不能覆盖新消息。 */
  const load = async (
    id: string,
    signal?: AbortSignal,
    started?: Promise<Detail>,
  ): Promise<Detail | undefined> => {
    const request = ++latestLoad.current;
    const data = await (started ?? readDetail(`/api/ai/sessions/${id}`, signal));
    if (request !== latestLoad.current || selection.current !== id || signal?.aborted) return;
    if (started && data.messages.length > firstVisibleRows + 1) setRecentOnly(true);
    setDetail((previous) => mergeLatest(previous, data));
    setError((previous) => (previous === '读取会话失败。' ? '' : previous));
    return data;
  };
  // 切换提交时撤销上个会话的轮询。开发模式重复挂载结束后再接管点击发出的请求。
  useLayoutEffect(() => {
    if (!active || !selected || busy) return;
    let request: AbortController | undefined;
    let attempt = 0;
    let timer: number | undefined;
    // 1、保存操作自行读取新消息，空闲会话无需持续重读整个对话。
    const schedule = (): void => {
      if (!document.hidden)
        timer = window.setTimeout(() => void refresh(), !loaded || pending ? 2_000 : 30_000);
    };
    async function refresh(): Promise<void> {
      // 同轮清理早于微任务执行，已撤销的挂载不能消耗首读或重复发起 GET。
      const current = ++attempt;
      await Promise.resolve();
      if (current !== attempt || document.hidden) return;
      const initial = !loaded ? takeRead(selected) : undefined;
      const controller = initial?.controller ?? new AbortController();
      request = controller;
      try {
        const first = loaded
          ? undefined
          : (initial?.response ?? readLatest(selected, controller.signal));
        await load(selected, controller.signal, first);
      } catch {
        if (!controller.signal.aborted) setError('读取会话失败。');
      }
      if (!controller.signal.aborted) schedule();
    }
    // 2、隐藏时只中止后台读取，回来时主动核对其他窗口的编辑与回复进度。
    const stop = (): void => {
      attempt++;
      request?.abort();
      window.clearTimeout(timer);
    };
    const onVisibilityChange = (): void => {
      stop();
      if (document.hidden) takeRead(selected)?.controller.abort();
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (loaded) schedule();
    else void refresh();
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stop();
    };
  }, [active, selected, loaded, pending, busy, takeRead]);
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
    // 复用草稿 UUID，首帧前断线也能通过相同地址核对是否写入。
    const sessionId = (selection.current ||= crypto.randomUUID());
    const create = selected
      ? undefined
      : {
          title: Array.from(text.trim().replace(/\s+/gu, ' ')).slice(0, 32).join(''),
          promptId,
          projectId: project || null,
        };
    let announced = !!selected;
    const announce = (session: Detail['session']): void => {
      if (!announced) {
        announced = true;
        created(threadKey, session);
      }
    };
    const readBack = async (): Promise<Detail | undefined> => {
      const result = await load(sessionId);
      if (result) announce(result.session);
      return result;
    };
    const controller = new AbortController();
    stickToBottom.current = true;
    setGeneration(controller);
    const payload = retry
      ? { retryMessageId: retry.id, expectedUpdatedAt: retry.updatedAt }
      : { content: text, create };
    const accepted = (): void => {
      if (!retry) setText('');
    };
    let applied: { detail: Detail; pending: Message } | undefined;
    let complete: Message | undefined;
    let rejectedBeforeCreate = false;
    try {
      const response = await fetch(`/api/ai/sessions/${sessionId}`, {
        method: 'POST',
        signal: controller.signal,
        headers: await mutationHeaders(),
        body: JSON.stringify({ ...payload, stream: true }),
      });
      if (!response.ok) {
        const body = (await response.json()) as { error?: { message: string; messageId?: string } };
        // 首次发送在校验阶段被拒绝时没有会话可读，立即把错误和输入权交还用户。
        rejectedBeforeCreate = !!create && response.status === 400 && !body.error?.messageId;
        if (body.error?.messageId) accepted();
        throw new Error(body.error?.message ?? '发送失败。');
      }
      if (response.headers.get('content-type')?.includes('text/event-stream')) {
        const final = await readReplyStream(
          response,
          sessionId,
          (receipt) => {
            accepted();
            if (controller.signal.aborted) return;
            const merged = receipt && acceptReceipt(detail, receipt);
            const pending = receipt?.messages.at(-1);
            if (merged && pending && (!retry || pending.id === retry.id)) {
              applied = { detail: merged, pending };
              ++latestLoad.current;
              setDetail(merged);
              announce(merged.session);
            } else {
              // 版本已变化或旧开始帧缺少占位：后台核对，不能暂停读取流。
              void readBack().catch(() => undefined);
            }
          },
          (id, text) => {
            if (!controller.signal.aborted) draft.update(id, text);
          },
        );
        const base = applied;
        if (
          !controller.signal.aborted &&
          selection.current === sessionId &&
          base?.pending.id === final.id
        ) {
          complete = final;
          setDetail({ ...base.detail, messages: [...base.detail.messages.slice(0, -1), final] });
        }
      } else if (response.headers.get('content-type')?.includes('application/json')) {
        await response.json();
        accepted();
      } else throw new Error('无法识别回复格式。');
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      // 完成帧已持久化；仅在异常、取消、版本不符或非流式响应时回读。
      setGeneration(null);
      draft.clear();
      const updated =
        complete || rejectedBeforeCreate
          ? undefined
          : await readBack().catch((failure: unknown) => {
              if (announced) throw failure;
              return undefined;
            });
      const status = complete?.status ?? updated?.messages.at(-1)?.status;
      report(
        threadKey,
        false,
        false,
        status === 'completed' ? '已完成' : status === 'failed' ? '失败' : '',
      );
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
  const editMessage = useCallback((message: Message) => {
    setEditing(message.id);
    setEdited(message.content);
  }, []);

  // 仅保留最近一页已读历史的节点。长历史、在途操作和编辑仍只保留状态。
  if (
    !active &&
    (!retainHistory ||
      !loaded ||
      detail.messages.length > 50 ||
      busy ||
      pending ||
      editing ||
      error)
  )
    return null;
  return (
    <div
      hidden={!active}
      inert={!active}
      className={[styles.conversation, fullscreen ? styles.fullscreen : '']
        .filter(Boolean)
        .join(' ')}
    >
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {!selected || detail?.session.id === selected ? (
        <>
          {session && detail && (
            <>
              {active && (
                <header className={styles.threadHeading}>
                  <span className={styles.threadIcon}>
                    <Icon name="interview" size={19} />
                  </span>
                  <h2>{detail.session.title}</h2>
                  <small className={styles.roleName}>
                    {roles.items.find((role) => role.id === session.promptId)?.name ?? '提示词缺失'}
                  </small>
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
              )}
              <ol
                ref={messagesRef}
                aria-label="对话消息"
                className={styles.messages}
                onScroll={(event) => {
                  const messages = event.currentTarget;
                  // 隐藏或切换布局时滚动容器可能被重置，不能覆盖上一次阅读位置。
                  if (!active || !messages.clientHeight) return;
                  scroll.current = messages.scrollTop;
                  stickToBottom.current =
                    messages.scrollHeight - messages.scrollTop - messages.clientHeight < 48;
                }}
              >
                {!recentOnly && (detail.messages[0]?.sequence ?? 1) > 1 && (
                  <li>
                    <button
                      className={styles.edit}
                      disabled={busy}
                      onClick={() => {
                        action(async () => {
                          const response = await fetch(
                            '/api/ai/sessions/' +
                              selected +
                              '?before=' +
                              String(detail.messages[0]?.sequence),
                          );
                          if (!response.ok) throw new Error('读取历史失败');
                          const { data } = (await response.json()) as { data: Detail };
                          rememberPosition();
                          stickToBottom.current = false;
                          setDetail(
                            (current) =>
                              current && {
                                ...current,
                                messages: [...data.messages, ...current.messages],
                              },
                          );
                        });
                      }}
                    >
                      加载更早消息
                    </button>
                  </li>
                )}
                <HistoryRows
                  messages={history}
                  busy={busy}
                  editing={editing}
                  onEdit={editMessage}
                  onError={setError}
                  onRetry={
                    last?.role === 'assistant' &&
                    (last.status === 'failed' || last.status === 'cancelled')
                      ? () => {
                          action(() => sendReply(last));
                        }
                      : undefined
                  }
                  renderEdit={
                    editing
                      ? (message) => (
                          <form
                            className={styles.messageForm}
                            onSubmit={(event) => {
                              event.preventDefault();
                              action(async () => {
                                const saved = (await mutate(
                                  `/api/ai/sessions/${selected}`,
                                  'PATCH',
                                  {
                                    messageId: message.id,
                                    content: edited,
                                    expectedUpdatedAt: message.updatedAt,
                                  },
                                )) as Message;
                                setEditing(null);
                                setDetail(
                                  (current) =>
                                    current && {
                                      ...current,
                                      messages: current.messages.map((m) =>
                                        m.id === message.id ? saved : m,
                                      ),
                                    },
                                );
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
                        )
                      : undefined
                  }
                />
                {pending && <PendingReply id={last.id} draft={draft} follow={stickToBottom} />}
              </ol>
            </>
          )}
          {active && (
            <form
              className={styles.composer}
              data-new={!session}
              onSubmit={(event) => {
                event.preventDefault();
                action(async () => {
                  await sendReply();
                });
              }}
            >
              {!session && (
                <div className={styles.choices}>
                  <SelectField
                    compact
                    name="prompt"
                    label="提示词"
                    value={promptId}
                    disabled={busy}
                    options={roles.items.map((item) => ({ value: item.id, label: item.name }))}
                    onValueChange={setChoice}
                  />
                  <SelectField
                    compact
                    name="project"
                    label="关联项目（可选）"
                    value={project}
                    disabled={busy}
                    options={[
                      { value: '', label: '不关联项目' },
                      ...projects.map((item) => ({ value: item.id, label: item.name })),
                    ]}
                    onValueChange={setProject}
                  />
                </div>
              )}
              <div className={styles.composerField}>
                <textarea
                  aria-label="消息"
                  placeholder="输入消息"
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
                      draft.clear();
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
          )}
        </>
      ) : !error ? (
        <div className={styles.emptyThread} role="status">
          <span className={styles.emptyIcon}>
            <Icon name="interview" size={28} />
          </span>
          <p>正在读取会话…</p>
        </div>
      ) : null}
    </div>
  );
});
