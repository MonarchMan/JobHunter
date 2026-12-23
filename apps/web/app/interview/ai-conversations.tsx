'use client';
import { useState, useEffect, useRef, type ReactElement } from 'react';
import { Icon } from '../components/ui-icon.js';
import { AiPromptEditor } from './ai-prompt-editor.js';
import { ConversationThread } from './conversation-thread.js';
import { WorkspaceDialog, type Target } from './workspace-dialog.js';
import {
  mutate,
  endpoint,
  type AiSession,
  type AiProject,
  type Thread,
  type Roles,
} from './ai-workspace.js';
import styles from './ai-conversations.module.css';

/** 最近打开的会话排在前面。只保留少量闲置视图，未发送输入和在途请求优先。 */
function activate(previous: Thread[], next: Thread): Thread[] {
  return [
    { ...next, result: '' },
    ...previous
      .filter((t) => t.key !== next.key)
      .filter((t, index) => index < 3 || !!t.busy || !!t.keep),
  ];
}
/** 左侧索引独立于当前阅读区，搜索和归档过滤不卸载生成中的会话。 */
export function AiConversations(props: {
  sessions: readonly AiSession[];
  projects: AiProject[];
  roles: Roles;
}): ReactElement {
  const [items, setItems] = useState(props.sessions);
  const [projects, setProjects] = useState(props.projects);
  const [roles, setRoles] = useState(props.roles);
  const [threads, setThreads] = useState<Thread[]>([
    { key: props.sessions[0]?.id ?? 'initial', session: props.sessions[0] ?? null, project: '' },
  ]);
  const current = threads[0];
  if (!current) throw new Error('Missing current thread');
  const [open, setOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [editor, setEditor] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [more, setMore] = useState(items.length === 30);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const searched = useRef(false);
  const reload = (): void => {
    setOffset(0);
    setRefresh((n) => n + 1);
  };
  // 1、首次沿用服务端索引。后续仅查询当前筛选，不下载历史正文。
  useEffect(() => {
    if (!searched.current && !query && !archived && !offset && !refresh) return;
    searched.current = true;
    const controller = new AbortController();
    const params = new URLSearchParams({ q: query, offset: String(offset) });
    if (archived) params.set('archived', '1');
    setLoading(true);
    const timer = window.setTimeout(
      () => {
        void fetch(endpoint + '?' + params.toString(), { signal: controller.signal })
          .then(async (response) => {
            if (!response.ok) throw new Error();
            const { data } = (await response.json()) as { data: AiSession[] };
            if (controller.signal.aborted) return;
            setItems((prev) =>
              offset ? [...new Map([...prev, ...data].map((x) => [x.id, x])).values()] : data,
            );
            setMore(data.length === 30);
            setError('');
          })
          .catch(() => {
            if (!controller.signal.aborted) setError('读取对话列表失败。');
          })
          .finally(() => {
            if (!controller.signal.aborted) setLoading(false);
          });
      },
      query && !offset ? 180 : 0,
    );
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, archived, offset, refresh]);
  // 2、草稿不写库，直到发送后才获得稳定的服务端会话标识。
  const choose = (session: AiSession | null, project = ''): void => {
    const key = crypto.randomUUID();
    setThreads((prev) => {
      const existing = prev.find((t) =>
        session ? t.session?.id === session.id : !t.session && !t.busy && t.project === project,
      );
      return activate(prev, existing ? { ...existing, session } : { key, session, project });
    });
    setOpen(false);
  };
  const changed = (updated: AiSession): void => {
    setThreads((prev) =>
      prev.map((t) => (t.session?.id === updated.id ? { ...t, session: updated } : t)),
    );
    reload();
  };
  const patch = async (item: AiSession, change: object): Promise<void> => {
    try {
      changed((await mutate(endpoint, 'PATCH', { id: item.id, ...change })) as AiSession);
    } catch {
      setError('更新对话失败。');
    }
  };
  const row = (item: AiSession): ReactElement => {
    const thread = threads.find((t) => t.session?.id === item.id);
    return (
      <div key={item.id} className={styles.row} data-active={current.session?.id === item.id}>
        {item.pinnedAt !== null && <small>置顶</small>}
        <button
          className={styles.rowTitle}
          aria-current={current.session?.id === item.id}
          title={item.title}
          onClick={() => {
            choose(item);
          }}
        >
          {item.title}
        </button>
        {thread?.busy ? (
          <small role="status">生成中</small>
        ) : (
          thread?.result && <small>{thread.result}</small>
        )}
        <button
          className={styles.edit}
          aria-label={'管理 ' + item.title}
          onClick={() => {
            setTarget({ session: item });
          }}
        >
          <Icon name="more" size={16} />
        </button>
      </div>
    );
  };
  const add = (project?: AiProject): ReactElement => (
    <button
      className={styles.icon}
      aria-label={project ? '在 ' + project.name + ' 下新建对话' : '新建会话'}
      title="新建对话"
      onClick={() => {
        choose(null, project?.id);
      }}
    >
      <Icon name="plus" size={17} />
    </button>
  );
  return (
    <section className={styles.workspace} aria-label="AI 对话">
      <aside className={styles.settings} inert={fullscreen}>
        <button
          type="button"
          className={styles.settingsToggle}
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          会话设置
          <Icon name={open ? 'chevronUp' : 'chevronDown'} size={16} />
        </button>
        <div className={styles.settingsFields} data-open={open}>
          <div inert={editor}>
            <div className={styles.row}>
              <input
                aria-label="搜索对话"
                type="search"
                placeholder="搜索对话"
                maxLength={200}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setExpanded(e.target.value.trim() ? projects.map((p) => p.id) : []);
                  setOffset(0);
                }}
              />
              {add()}
            </div>
            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
            <div className={styles.row}>
              <h2>项目</h2>
              <button
                className={styles.edit}
                aria-label="新建项目"
                title="新建项目"
                onClick={() => {
                  setTarget({ project: null });
                }}
              >
                <Icon name="plus" size={16} />
              </button>
            </div>
            {projects.map((project) => {
              const folded = !expanded.includes(project.id);
              const children = items.filter((x) => x.projectId === project.id);
              if ((query || archived) && !children.length) return null;
              return (
                <div key={project.id}>
                  <div className={styles.row}>
                    <button
                      className={styles.rowTitle}
                      title={project.name}
                      aria-expanded={!folded}
                      onClick={() => {
                        setExpanded(
                          folded
                            ? [...expanded, project.id]
                            : expanded.filter((id) => id !== project.id),
                        );
                      }}
                    >
                      <Icon name="folder" size={17} />
                      <span>{project.name}</span>
                    </button>
                    {add(project)}
                    <button
                      className={styles.edit}
                      aria-label={'管理项目 ' + project.name}
                      onClick={() => {
                        setTarget({ project });
                      }}
                    >
                      <Icon name="more" size={16} />
                    </button>
                  </div>
                  {!folded && (
                    <div className={styles.nested}>
                      {children.length ? (
                        children.map(row)
                      ) : (
                        <small className={styles.noChats}>暂无对话</small>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            <div className={styles.row}>
              <h2>对话</h2>
              <button
                className={styles.edit}
                aria-pressed={archived}
                onClick={() => {
                  setArchived(!archived);
                  setOffset(0);
                }}
              >
                {archived ? '返回全部' : '已归档'}
              </button>
            </div>
            {threads
              .filter((t) => !t.session && t !== current && (!!t.busy || !!t.keep))
              .map((t) => (
                <div className={styles.row} key={t.key}>
                  <button
                    className={styles.rowTitle}
                    onClick={() => {
                      setThreads((prev) => activate(prev, t));
                      setOpen(false);
                    }}
                  >
                    {projects.find((p) => p.id === t.project)?.name ?? '新对话'} ·{' '}
                    {t.busy ? '生成中' : '草稿'}
                  </button>
                </div>
              ))}
            {items.filter((x) => !x.projectId).map(row)}
            {!items.length && !loading && <p className={styles.roleName}>暂无对话</p>}
            {more && (
              <button
                className={styles.edit}
                disabled={loading}
                onClick={() => {
                  setOffset(offset + 30);
                }}
              >
                加载更多
              </button>
            )}
          </div>
          <button
            className={styles.promptButton}
            disabled={editor}
            onClick={() => {
              setEditor(true);
              setOpen(false);
            }}
          >
            <Icon name="sliders" size={17} />
            提示词管理
            <Icon name="chevronRight" size={16} />
          </button>
        </div>
      </aside>
      {editor && (
        <AiPromptEditor
          initialId={current.session?.promptId ?? roles.defaultId}
          onChange={setRoles}
          onReturn={() => {
            setEditor(false);
          }}
        />
      )}
      {threads.map((t) => (
        <ConversationThread
          key={t.key}
          session={t.session}
          active={t === current && !editor}
          projects={projects}
          roles={roles}
          initialProject={t.project}
          onFullscreen={setFullscreen}
          created={(session) => {
            setThreads((prev) => prev.map((x) => (x.key === t.key ? { ...x, session } : x)));
            setArchived(false);
            setQuery('');
            setOffset(0);
            setItems((prev) => [session, ...prev]);
            const projectId = session.projectId;
            if (projectId)
              setExpanded((prev) => (prev.includes(projectId) ? prev : [...prev, projectId]));
          }}
          report={(busy, keep, result) => {
            setThreads((prev) =>
              prev.map((x) =>
                x.key === t.key
                  ? {
                      ...x,
                      busy,
                      keep,
                      ...(result !== undefined && x !== prev[0] ? { result } : {}),
                    }
                  : x,
              ),
            );
            if (result !== undefined) reload();
          }}
        />
      ))}
      {target && (
        <WorkspaceDialog
          target={target}
          projects={projects}
          close={() => {
            setTarget(null);
          }}
          patch={(change) => {
            if ('session' in target) void patch(target.session, change);
            setTarget(null);
          }}
          saved={(change) => {
            setTarget(null);
            if (Array.isArray(change)) {
              setProjects(change);
              setThreads((prev) =>
                prev.map((t) =>
                  t.session?.projectId && !change.some((p) => p.id === t.session?.projectId)
                    ? { ...t, session: { ...t.session, projectId: null } }
                    : t,
                ),
              );
              reload();
            } else if (change) changed(change);
            else if ('session' in target) {
              setThreads((prev) => {
                const next = prev.filter((t) => t.session?.id !== target.session.id);
                return next.length ? next : [{ session: null, key: 'initial', project: '' }];
              });
              reload();
            }
          }}
        />
      )}
    </section>
  );
}
