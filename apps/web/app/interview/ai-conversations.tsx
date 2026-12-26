'use client';
import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useId,
  useLayoutEffect,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Icon } from '../components/ui-icon.js';
import { AiPromptEditor } from './ai-prompt-editor.js';
import { ConversationThread } from './conversation-thread.js';
import { ProjectDialog } from './project-dialog.js';
import { SessionMenu, type SessionMenuAnchor } from './session-menu.js';
import { SessionRow } from './session-row.js';
import {
  mutate,
  endpoint,
  readLatest,
  type ConversationDetail,
  type SessionRead,
  type AiSession,
  type AiProject,
  type Thread,
  type Roles,
} from './ai-workspace.js';
import styles from './ai-conversations.module.css';

/** 保留服务端侧栏布局，等事件绑定后再开放点击和键盘操作。 */
function ConversationSidebar({
  fullscreen,
  children,
}: {
  fullscreen: boolean;
  children: ReactNode;
}): ReactElement {
  const sidebar = useRef<HTMLElement>(null);
  // 服务端固定输出等待状态。子节点接管后同步更新原生属性，避免整页再提交一轮。
  useLayoutEffect(() => {
    const element = sidebar.current;
    if (!element) return;
    element.inert = fullscreen;
    element.removeAttribute('aria-busy');
  }, [fullscreen]);
  return (
    <aside ref={sidebar} className={styles.settings} inert aria-busy="true">
      {children}
    </aside>
  );
}

/** 分组开关与单个项目的目录开关互相独立。 */
interface SidebarView {
  projectsOpen: boolean;
  sessionsOpen: boolean;
  expanded: string[];
}

const initialView: SidebarView = { projectsOpen: true, sessionsOpen: true, expanded: [] };

/** 移动或创建对话后，仅展开它所在的分组和项目。 */
function revealSession(view: SidebarView, projectId: string | null): SidebarView {
  if (!projectId) return { ...view, sessionsOpen: true };
  return {
    ...view,
    projectsOpen: true,
    expanded: view.expanded.includes(projectId) ? view.expanded : [...view.expanded, projectId],
  };
}

/** 只隐藏列表，保留行内编辑状态和标题右侧的独立操作。 */
function SidebarGroup({
  title,
  open,
  onToggle,
  action,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  action: ReactElement;
  children: ReactNode;
}): ReactElement {
  const id = useId();
  return (
    <>
      <div className={styles.row}>
        <h2>
          <button
            type="button"
            className={styles.groupToggle}
            aria-expanded={open}
            aria-controls={id}
            onClick={onToggle}
          >
            <Icon name={open ? 'chevronDown' : 'chevronRight'} size={15} />
            {title}
          </button>
        </h2>
        {action}
      </div>
      <div id={id} hidden={!open}>
        {children}
      </div>
    </>
  );
}

/** 最近打开的会话排在前面。只保留少量闲置视图，未发送输入和在途请求优先。 */
function activate(previous: Thread[], next: Thread): Thread[] {
  const leaving = previous[0];
  // 只保留离开时已经打开的列表，不能在草稿发送成功或后台生成结束时再挂载。
  const previousKey = next.session && leaving?.session && !leaving.busy ? leaving.key : undefined;
  return [
    { ...next, previousKey, result: '' },
    ...previous
      .filter((t) => t.key !== next.key)
      .filter((t, index) => index < 3 || !!t.busy || !!t.keep),
  ];
}
/** 左侧索引独立于当前阅读区，搜索和归档过滤不卸载生成中的会话。 */
export function AiConversations(props: {
  sessions: readonly AiSession[];
  initialDetail: ConversationDetail | null;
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
  // 只在打开时选定角色，修改默认值不应触发编辑器重新读取。
  const [editorRole, setEditorRole] = useState<string | null>(null);
  const editor = editorRole !== null;
  /** 正文留在编辑器，选择器的内容有变化时才通知保留的会话。 */
  const updateRoles = useCallback(({ defaultId, items }: Roles) => {
    setRoles((previous) => {
      if (
        defaultId === previous.defaultId &&
        items.length === previous.items.length &&
        items.every(({ id, name }, i) => {
          const role = previous.items[i];
          return role?.id === id && role.name === name;
        })
      )
        return previous;
      return { defaultId, items: items.map(({ id, name }) => ({ id, name })) };
    });
  }, []);
  const [projectDialog, setProjectDialog] = useState<{ project: AiProject | null } | null>(null);
  const [menu, setMenu] = useState<SessionMenuAnchor | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const closeMenu = useCallback(() => {
    setMenu(null);
  }, []);
  const menuSession = menu && items.find((item) => item.id === menu.id);
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [more, setMore] = useState(items.length === 30);
  const [loading, setLoading] = useState(false);
  // 搜索与归档临时展开结果，清除筛选后仍使用浏览时的分组和目录状态。
  const [browseView, setBrowseView] = useState(initialView);
  const [resultsView, setResultsView] = useState(initialView);
  const filtering = !!query || archived;
  const view = filtering ? resultsView : browseView;
  const setView = filtering ? setResultsView : setBrowseView;
  const showResults = (): void => {
    setResultsView({ ...initialView, expanded: projects.map((project) => project.id) });
    setOffset(0);
  };
  const searched = useRef(false);
  const reload = useCallback((): void => {
    setOffset(0);
    setRefresh((n) => n + 1);
  }, []);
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
  // 2、点击时先发出读取，让它与新视图的挂载并行。只有对应视图可以接管一次。
  const opening = useRef<(SessionRead & { id: string }) | null>(null);
  const takeRead = useCallback((id: string): SessionRead | undefined => {
    const pending = opening.current;
    if (pending?.id !== id) return;
    opening.current = null;
    return pending;
  }, []);
  useLayoutEffect(() => () => opening.current?.controller.abort(), []);
  const choose = useCallback(
    (session: AiSession | null, firstOpen: boolean, project = ''): void => {
      opening.current?.controller.abort();
      opening.current = null;
      if (session && firstOpen && !document.hidden) {
        const controller = new AbortController();
        const response = readLatest(session.id, controller.signal);
        // 切换过快时可能没有组件接管。已接管的原 Promise 仍交给视图展示失败。
        void response.catch(() => undefined);
        opening.current = { id: session.id, controller, response };
      }
      // 2.a、草稿不写库，直到发送后才获得稳定的服务端会话标识。
      // 与首屏的原始 ID 区分，淘汰后再打开时必须重读，不能复用服务端初值。
      const key = session ? 'session-' + session.id : crypto.randomUUID();
      setThreads((prev) => {
        const existing = prev.find((t) =>
          session ? t.session?.id === session.id : !t.session && !t.busy && t.project === project,
        );
        return activate(prev, existing ? { ...existing, session } : { key, session, project });
      });
      setOpen(false);
    },
    [],
  );
  const changed = useCallback(
    (updated: AiSession): void => {
      setThreads((prev) =>
        prev.map((t) => (t.session?.id === updated.id ? { ...t, session: updated } : t)),
      );
      reload();
    },
    [reload],
  );
  /** 移动成功后展开目标项目，让会话的去向可见。 */
  const patch = useCallback(
    async (
      item: AiSession,
      change: {
        title?: string;
        pinned?: boolean;
        archived?: boolean;
        projectId?: string | null;
      },
    ): Promise<boolean> => {
      try {
        const updated = (await mutate(endpoint, 'PATCH', { id: item.id, ...change })) as AiSession;
        const destination = change.projectId;
        if (destination !== undefined) setView((prev) => revealSession(prev, destination));
        changed(updated);
        return true;
      } catch {
        setError('更新对话失败。');
        return false;
      }
    },
    [changed, setView],
  );
  // 行内传回自己的会话，切换或打开菜单时不重新创建所有行的回调。
  const rename = useCallback((item: AiSession, title: string) => patch(item, { title }), [patch]);
  const cancelRename = useCallback((sessionId: string) => {
    setRenameId((id) => (id === sessionId ? null : id));
  }, []);
  /** 确认后永久删除指定会话；其他已打开会话和草稿仍保留。 */
  const remove = async (item: AiSession): Promise<void> => {
    if (!window.confirm('永久删除此对话和所有消息？')) return;
    try {
      await mutate(`${endpoint}/${item.id}`, 'DELETE', {});
      setThreads((prev) => {
        const next = prev.filter((t) => t.session?.id !== item.id);
        return next.length ? next : [{ session: null, key: 'initial', project: '' }];
      });
      reload();
    } catch {
      setError('删除对话失败。');
    }
  };
  // 子视图用稳定键上报，菜单、筛选和侧栏变化无需重绘所有历史。
  const onCreated = useCallback((key: string, session: AiSession) => {
    setThreads((prev) => prev.map((x) => (x.key === key ? { ...x, session } : x)));
    setArchived(false);
    setQuery('');
    setOffset(0);
    setItems((prev) => [session, ...prev]);
    setBrowseView((prev) => revealSession(prev, session.projectId));
  }, []);
  const report = useCallback(
    (key: string, busy: boolean, keep: boolean, result?: string) => {
      setThreads((prev) =>
        prev.map((x) =>
          x.key === key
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
    },
    [reload],
  );
  const row = (item: AiSession): ReactElement => (
    <SessionRow
      key={item.id}
      session={item}
      thread={threads.find((t) => t.session?.id === item.id)}
      active={current.session?.id === item.id}
      renaming={renameId === item.id}
      onChoose={choose}
      onMenu={setMenu}
      onRename={rename}
      onCancelRename={cancelRename}
    />
  );
  const add = (project?: AiProject): ReactElement => (
    <button
      className={styles.icon}
      aria-label={project ? '在 ' + project.name + ' 下新建对话' : '新建会话'}
      title="新建对话"
      onClick={() => {
        choose(null, false, project?.id);
      }}
    >
      <Icon name="plus" size={17} />
    </button>
  );
  return (
    <section className={styles.workspace} aria-label="AI 对话">
      <ConversationSidebar fullscreen={fullscreen}>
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
                  showResults();
                }}
              />
              {add()}
            </div>
            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
            <SidebarGroup
              title="项目"
              open={view.projectsOpen}
              onToggle={() => {
                setView({ ...view, projectsOpen: !view.projectsOpen });
              }}
              action={
                <button
                  className={styles.edit}
                  aria-label="新建项目"
                  title="新建项目"
                  onClick={() => {
                    setProjectDialog({ project: null });
                  }}
                >
                  <Icon name="plus" size={16} />
                </button>
              }
            >
              {projects.map((project) => {
                const folded = !view.expanded.includes(project.id);
                const children =
                  folded && !filtering ? [] : items.filter((x) => x.projectId === project.id);
                if (filtering && !children.length) return null;
                return (
                  <div key={project.id}>
                    <div className={styles.row}>
                      <button
                        className={styles.rowTitle}
                        title={project.name}
                        aria-expanded={!folded}
                        onClick={() => {
                          setView({
                            ...view,
                            expanded: folded
                              ? [...view.expanded, project.id]
                              : view.expanded.filter((id) => id !== project.id),
                          });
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
                          setProjectDialog({ project });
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
            </SidebarGroup>
            <SidebarGroup
              title="对话"
              open={view.sessionsOpen}
              onToggle={() => {
                setView({ ...view, sessionsOpen: !view.sessionsOpen });
              }}
              action={
                <button
                  className={styles.edit}
                  aria-pressed={archived}
                  onClick={() => {
                    setArchived(!archived);
                    showResults();
                  }}
                >
                  {archived ? '返回全部' : '已归档'}
                </button>
              }
            >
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
            </SidebarGroup>
            {more && (view.projectsOpen || view.sessionsOpen) && (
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
              setEditorRole(current.session?.promptId ?? roles.defaultId);
              setOpen(false);
            }}
          >
            <Icon name="sliders" size={17} />
            提示词管理
            <Icon name="chevronRight" size={16} />
          </button>
        </div>
      </ConversationSidebar>
      {editor && (
        <AiPromptEditor
          initialId={editorRole}
          onChange={updateRoles}
          onReturn={() => {
            setEditorRole(null);
          }}
        />
      )}
      {/* 按稳定键放置视图，切回时只切换可见性，避免移动整段历史节点。 */}
      {threads
        .toSorted((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
        .map((t) => (
          <ConversationThread
            key={t.key}
            session={t.session}
            initialDetail={props.initialDetail?.session.id === t.key ? props.initialDetail : null}
            active={t === current && !editor}
            retainHistory={
              editor ? t === current : t === threads[1] && current.previousKey === t.key
            }
            projects={projects}
            roles={roles}
            initialProject={t.project}
            onFullscreen={setFullscreen}
            threadKey={t.key}
            takeRead={takeRead}
            created={onCreated}
            report={report}
          />
        ))}
      {menu && menuSession && !editor && !fullscreen && (
        <SessionMenu
          key={menu.id}
          anchor={menu}
          session={menuSession}
          projects={projects}
          onClose={closeMenu}
          onPatch={(change) => void patch(menuSession, change)}
          onRename={() => {
            setRenameId(menu.id);
          }}
          onDelete={() => void remove(menuSession)}
        />
      )}
      {projectDialog && (
        <ProjectDialog
          project={projectDialog.project}
          close={() => {
            setProjectDialog(null);
          }}
          saved={(change) => {
            setProjectDialog(null);
            setProjects(change);
            if (!projectDialog.project) {
              // 空项目不会命中会话搜索，创建后回到普通列表以便直接进入。
              setQuery('');
              setArchived(false);
              setBrowseView((prev) => ({ ...prev, projectsOpen: true }));
            }
            setThreads((prev) =>
              prev.map((t) =>
                t.session?.projectId && !change.some((p) => p.id === t.session?.projectId)
                  ? { ...t, session: { ...t.session, projectId: null } }
                  : t,
              ),
            );
            reload();
          }}
        />
      )}
    </section>
  );
}
