'use client';
import { useState, useRef, useLayoutEffect, type ReactElement } from 'react';

import { mutate, endpoint, type AiProject } from './ai-workspace.js';
import { Icon } from '../components/ui-icon.js';
import styles from './ai-conversations.module.css';

/** 编辑工作区项目及其关联目录；删除项目后，原会话仍可在普通对话中查看。 */
export function ProjectDialog({
  project,
  close,
  saved,
}: {
  project: AiProject | null;
  close: () => void;
  saved: (projects: AiProject[]) => void;
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(project?.name ?? '');
  const [roots, setRoots] = useState(project?.roots ?? []);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // 卸载前退出原生模态，让浏览器把键盘焦点还给打开它的按钮。
    return () => element?.close();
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

  /** 保存项目名称和目录，或在确认后解除项目与会话的关联。 */
  const submit = async (remove = false): Promise<void> => {
    if (remove && !window.confirm('删除项目？对话将移至普通对话，磁盘文件不受影响。')) return;
    setBusy(true);
    try {
      saved(
        (await mutate(
          endpoint + '?project',
          'PATCH',
          remove ? { deleteId: project?.id } : { id: project?.id, name, roots },
        )) as AiProject[],
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
      setBusy(false);
    }
  };

  const title = project ? '编辑项目' : '新建项目';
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
          <span className={styles.projectName}>
            <Icon name="folder" size={19} />
            <input
              aria-label="项目名称"
              disabled={busy}
              placeholder="项目名称"
              required
              maxLength={160}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </span>
        </label>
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
        {error && <p role="alert">{error}</p>}
        <div className={styles.actions}>
          {project && (
            <button
              type="button"
              disabled={busy}
              className={styles.removeProject}
              onClick={() => void submit(true)}
            >
              移除本地项目
            </button>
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
