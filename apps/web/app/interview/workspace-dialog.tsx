'use client';
import { useState, useRef, useEffect, type ReactElement } from 'react';

import { mutate, endpoint, type AiSession, type AiProject } from './ai-workspace.js';
import { Icon } from '../components/ui-icon.js';
import styles from './ai-conversations.module.css';
/** 项目和会话使用同一紧凑编辑面板。 */
export type Target = { session: AiSession } | { project: AiProject | null };
export function WorkspaceDialog({
  target,
  projects,
  close,
  saved,
  patch,
}: {
  target: Target;
  patch: (change: object) => void;
  projects: AiProject[];
  close: () => void;
  saved: (change: AiSession | AiProject[] | null) => void;
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const session = 'session' in target ? target.session : null;
  const project = 'project' in target ? target.project : null;
  const [name, setName] = useState(session?.title ?? project?.name ?? '');
  const [roots, setRoots] = useState(project?.roots ?? []);
  const [link, setLink] = useState(session?.projectId ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  /** 取消选择保留当前草稿，重复添加同一目录只显示一次。 */
  const addFolders = async (): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      const added = (await mutate('/api/ai/project-folders', 'POST', {})) as string[];
      const merged = [...new Set([...roots, ...added])];
      if (merged.length > 32) setError('最多关联 32 个文件夹。');
      else setRoots(merged);
    } catch (err) {
      setError(err instanceof Error ? err.message : '选择文件夹失败。');
    } finally {
      setBusy(false);
    }
  };
  const submit = async (remove = false): Promise<void> => {
    if (
      remove &&
      !window.confirm(
        session ? '永久删除此对话和所有消息？' : '删除项目？对话将移至普通对话，磁盘文件不受影响。',
      )
    )
      return;
    setBusy(true);
    try {
      if (session) {
        if (remove) {
          await mutate(endpoint + '/' + session.id, 'DELETE', {});
          saved(null);
        } else
          saved(
            (await mutate(endpoint, 'PATCH', {
              id: session.id,
              title: name,
              projectId: link || null,
            })) as AiSession,
          );
      } else
        saved(
          (await mutate(
            endpoint + '?project',
            'PATCH',
            remove
              ? { deleteId: project?.id }
              : {
                  id: project?.id,
                  name,
                  roots,
                },
          )) as AiProject[],
        );
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
      setBusy(false);
    }
  };
  const title = session ? '管理对话' : project ? '编辑项目' : '新建项目';
  return (
    <dialog
      className={styles.dialog}
      ref={dialog}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        className={styles.createForm}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className={styles.dialogHeader}>
          <h2 className={styles.settingsTitle}>{title}</h2>
          <button
            type="button"
            disabled={busy}
            className={styles.icon}
            aria-label="关闭"
            onClick={close}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
        <label>
          {session ? '会话名称' : null}
          <span className={session ? undefined : styles.projectName}>
            {!session && <Icon name="folder" size={19} />}
            <input
              aria-label={session ? '会话名称' : '项目名称'}
              placeholder={session ? '会话名称' : '项目名称'}
              required
              maxLength={160}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          </span>
        </label>
        {session ? (
          <label>
            关联项目
            <select
              aria-label="移动到项目"
              value={link}
              onChange={(e) => {
                setLink(e.target.value);
              }}
            >
              <option value="">不关联项目</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <section aria-label="源文件夹">
            <h3 className={styles.folderTitle}>源文件夹</h3>
            <div className={styles.folders}>
              {roots.map((path) => {
                const label = path.split(/[\\/]/u).filter(Boolean).at(-1) ?? path;
                return (
                  <div key={path} className={styles.folder} title={path}>
                    <Icon name="folder" size={18} />
                    <span>{label}</span>
                    <button
                      type="button"
                      className={styles.icon}
                      disabled={busy}
                      aria-label={'移除文件夹 ' + label}
                      onClick={() => {
                        setRoots(roots.filter((x) => x !== path));
                      }}
                    >
                      <Icon name="close" size={15} />
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                className={styles.addFolder}
                disabled={busy || roots.length >= 32}
                onClick={() => void addFolders()}
              >
                <Icon name="folderPlus" size={18} />
                添加文件夹
              </button>
            </div>
          </section>
        )}
        {error && <p role="alert">{error}</p>}
        {session && (
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.edit}
              onClick={() => {
                patch({ pinned: !session.pinnedAt });
              }}
            >
              {session.pinnedAt ? '取消置顶' : '置顶'}
            </button>
            <button
              type="button"
              className={styles.edit}
              onClick={() => {
                patch({ archived: !session.archivedAt });
              }}
            >
              {session.archivedAt ? '恢复对话' : '归档'}
            </button>
          </div>
        )}
        <div className={styles.actions}>
          {(session ?? project) && (
            <button
              type="button"
              disabled={busy}
              className={session ? styles.edit : styles.removeProject}
              onClick={() => void submit(true)}
            >
              {session ? '删除' : '移除本地项目'}
            </button>
          )}
          {session && (
            <a className={styles.edit} href={endpoint + '/' + session.id + '?export'} download>
              导出 Markdown
            </a>
          )}
          <button className="button-secondary" type="button" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="button-primary" disabled={busy || !name.trim()}>
            保存
          </button>
        </div>
      </form>
    </dialog>
  );
}
