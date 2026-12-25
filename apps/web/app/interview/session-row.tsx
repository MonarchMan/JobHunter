'use client';

import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { Icon } from '../components/ui-icon.js';
import type { AiSession, Thread } from './ai-workspace.js';
import type { SessionMenuAnchor } from './session-menu.js';
import styles from './ai-conversations.module.css';

/** 会话行左键打开对话，右键、菜单键和触屏长按只打开操作菜单。 */
export const SessionRow = memo(function SessionRow({
  session,
  thread,
  active,
  renaming,
  onChoose,
  onMenu,
  onRename,
  onCancelRename,
}: {
  session: AiSession;
  thread: Thread | undefined;
  active: boolean;
  renaming: boolean;
  onChoose: (session: AiSession, firstOpen: boolean) => void;
  onMenu: (anchor: SessionMenuAnchor) => void;
  onRename: (session: AiSession, title: string) => Promise<boolean>;
  onCancelRename: (id: string) => void;
}): ReactElement {
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const wasRenaming = useRef(false);
  const gesture = useRef<{ timer: number; x: number; y: number; opened: boolean } | null>(null);
  const [name, setName] = useState(session.title);
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    if (renaming) {
      input.current?.focus({ preventScroll: true });
      input.current?.select();
    } else if (wasRenaming.current) trigger.current?.focus({ preventScroll: true });
    wasRenaming.current = renaming;
  }, [renaming]);

  /** 停止长按计时；打开后的标记保留到下一次指针按下，用于吞掉同一次手势产生的点击。 */
  function stopPress(): void {
    window.clearTimeout(gesture.current?.timer);
  }

  useEffect(() => stopPress, []);

  function openMenu(x: number, y: number, fromTouch = false): void {
    if (!trigger.current || renaming) return;
    setName(session.title);
    onMenu({ id: session.id, trigger: trigger.current, x, y, fromTouch });
  }

  return (
    <div
      className={styles.row}
      data-active={active}
      onContextMenu={(event) => {
        if (renaming) return;
        event.preventDefault();
        stopPress();
        const press = gesture.current;
        if (press?.opened) return;
        if (press) press.opened = true;
        openMenu(event.clientX, event.clientY, !!press);
      }}
    >
      {session.pinnedAt !== null && <small>置顶</small>}
      {renaming ? (
        <form
          className={styles.renameSession}
          onSubmit={(event) => {
            event.preventDefault();
            const title = name.trim();
            if (saving || !title) return;
            if (title === session.title) {
              onCancelRename(session.id);
              return;
            }
            setSaving(true);
            void onRename(session, title).then((saved) => {
              setSaving(false);
              if (saved) onCancelRename(session.id);
            });
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing && !saving) {
              event.preventDefault();
              onCancelRename(session.id);
            }
          }}
        >
          <input
            ref={input}
            aria-label="会话名称"
            value={name}
            required
            maxLength={160}
            readOnly={saving}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
          <button
            type="submit"
            className={styles.edit}
            aria-label="保存名称"
            title="保存名称"
            disabled={saving || !name.trim()}
          >
            <Icon name="check" size={16} />
          </button>
          <button
            type="button"
            className={styles.edit}
            aria-label="取消重命名"
            title="取消重命名"
            disabled={saving}
            onClick={() => {
              onCancelRename(session.id);
            }}
          >
            <Icon name="close" size={16} />
          </button>
        </form>
      ) : (
        <button
          type="button"
          ref={trigger}
          className={styles.rowTitle}
          aria-current={active}
          aria-haspopup="menu"
          aria-keyshortcuts="Shift+F10"
          title={session.title}
          onClick={(event) => {
            if (event.detail === 0 || !gesture.current?.opened) onChoose(session, !thread);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
              event.preventDefault();
              const box = event.currentTarget.getBoundingClientRect();
              openMenu(box.left, box.bottom);
            }
          }}
          onPointerDown={(event) => {
            stopPress();
            gesture.current = null;
            if (event.pointerType !== 'touch') return;
            const { clientX: x, clientY: y } = event;
            const press = {
              x,
              y,
              opened: false,
              timer: window.setTimeout(() => {
                press.opened = true;
                openMenu(x, y, true);
              }, 500),
            };
            gesture.current = press;
          }}
          onPointerMove={(event) => {
            const press = gesture.current;
            if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10)
              stopPress();
          }}
          onPointerUp={stopPress}
          onPointerCancel={stopPress}
        >
          {session.title}
        </button>
      )}
      {thread?.busy ? (
        <small role="status">生成中</small>
      ) : (
        thread?.result && <small>{thread.result}</small>
      )}
    </div>
  );
});
