'use client';

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../components/ui-icon.js';
import { endpoint, type AiProject, type AiSession } from './ai-workspace.js';
import styles from './session-menu.module.css';

/** 菜单按会话标识定位目标，并记住原行以恢复键盘焦点。 */
export interface SessionMenuAnchor {
  id: string;
  trigger: HTMLButtonElement;
  x: number;
  y: number;
  fromTouch: boolean;
}

const gutter = 8;

/** 固定定位按菜单的实际尺寸收进视口。 */
function place(menu: HTMLElement, x: number, y: number): void {
  const { clientWidth, clientHeight } = document.documentElement;
  const left = Math.max(gutter, Math.min(x, clientWidth - menu.offsetWidth - gutter));
  const top = Math.max(gutter, Math.min(y, clientHeight - menu.offsetHeight - gutter));
  menu.style.left = `${String(left)}px`;
  menu.style.top = `${String(top)}px`;
}

/** 只导航当前层级可用的菜单项。 */
function menuItems(menu: HTMLElement): HTMLElement[] {
  return Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)'));
}

/** 会话菜单挂到页面根部，避免被索引的滚动容器裁切。 */
export function SessionMenu({
  anchor,
  session,
  projects,
  onClose,
  onPatch,
  onRename,
  onDelete,
}: {
  anchor: SessionMenuAnchor;
  session: AiSession;
  projects: AiProject[];
  onClose: () => void;
  onPatch: (change: { pinned?: boolean; archived?: boolean; projectId?: string | null }) => void;
  onRename: () => void;
  onDelete: () => void;
}): ReactElement {
  const layer = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const moves = useRef<HTMLDivElement>(null);
  const moveButton = useRef<HTMLButtonElement>(null);
  const focusMoves = useRef(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const targets = projects.filter((project) => project.id !== session.projectId);
  const canMove = targets.length > 0 || session.projectId !== null;

  // 1、菜单在光标处展开，触及边缘时向内平移；项目子菜单优先贴在主菜单右侧。
  useLayoutEffect(() => {
    const menu = main.current;
    if (!menu) return;
    place(menu, anchor.x, anchor.y);
    menuItems(menu)[0]?.focus({ preventScroll: true });
  }, [anchor]);

  useLayoutEffect(() => {
    const submenu = moves.current;
    if (!moveOpen || !submenu || !main.current || !moveButton.current) return;
    const menuBox = main.current.getBoundingClientRect();
    const actionY = moveButton.current.getBoundingClientRect().top;
    const { clientWidth } = document.documentElement;
    const left =
      menuBox.right + submenu.offsetWidth + gutter <= clientWidth
        ? menuBox.right
        : menuBox.left - submenu.offsetWidth >= gutter
          ? menuBox.left - submenu.offsetWidth
          : menuBox.left;
    place(submenu, left, actionY);
    if (focusMoves.current) menuItems(submenu)[0]?.focus({ preventScroll: true });
    focusMoves.current = false;
  }, [moveOpen]);

  // 2、点击外部或滚动页面时收起；触屏松手移走焦点后仍可按 Escape 关闭。
  useLayoutEffect(() => {
    let openingTouch = anchor.fromTouch;
    const dismissOutside = (event: Event): void => {
      if (event.type === 'pointerdown') openingTouch = false;
      if (!(event.target instanceof Node) || !layer.current?.contains(event.target)) onClose();
    };
    const ignoreOpeningClick = (event: MouseEvent): void => {
      // 长按时菜单已覆盖触点，松手生成的同一手势点击不能选中任何菜单项。
      if (!openingTouch || event.detail === 0) return;
      openingTouch = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const escapeOutside = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      if (event.target instanceof Node && layer.current?.contains(event.target)) return;
      event.preventDefault();
      onClose();
      anchor.trigger.focus({ preventScroll: true });
    };
    window.addEventListener('pointerdown', dismissOutside);
    window.addEventListener('click', ignoreOpeningClick, true);
    window.addEventListener('scroll', dismissOutside, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('keydown', escapeOutside);
    return () => {
      window.removeEventListener('pointerdown', dismissOutside);
      window.removeEventListener('click', ignoreOpeningClick, true);
      window.removeEventListener('scroll', dismissOutside, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('keydown', escapeOutside);
    };
  }, [anchor, onClose]);

  /** 操作后还原键盘焦点，行内重命名可接着把焦点移给输入框。 */
  function run(action?: () => void): void {
    onClose();
    anchor.trigger.focus({ preventScroll: true });
    action?.();
  }

  /** 鼠标经过只显示子菜单，键盘和点击可将焦点移到项目项。 */
  function openMoves(focus: boolean): void {
    if (moveOpen && focus && moves.current)
      menuItems(moves.current)[0]?.focus({ preventScroll: true });
    else focusMoves.current = focus;
    setMoveOpen(true);
  }

  function back(): void {
    setMoveOpen(false);
    moveButton.current?.focus({ preventScroll: true });
  }

  /** Escape 从子菜单返回，方向键按当前菜单项循环移动。 */
  function navigate(event: KeyboardEvent<HTMLDivElement>, sub: boolean): void {
    const items = menuItems(event.currentTarget);
    const index = items.findIndex((item) => item === document.activeElement);
    switch (event.key) {
      case 'Tab':
        run();
        return;
      case 'Escape':
        if (sub) back();
        else run();
        break;
      case 'ArrowLeft':
        if (!sub) return;
        back();
        break;
      case 'ArrowRight':
        if (sub || event.target !== moveButton.current) return;
        openMoves(true);
        break;
      case 'ArrowDown':
        items[(index + 1) % items.length]?.focus();
        break;
      case 'ArrowUp':
        items[(Math.max(index, 0) + items.length - 1) % items.length]?.focus();
        break;
      case 'Home':
        items[0]?.focus();
        break;
      case 'End':
        items.at(-1)?.focus();
        break;
      case ' ': {
        // 下载链接默认只响应 Enter，菜单内也允许用 Space 激活。
        if (!(event.target instanceof HTMLAnchorElement)) return;
        event.target.click();
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  }

  return createPortal(
    <div
      ref={layer}
      onContextMenu={(event) => {
        event.preventDefault();
      }}
    >
      <div
        ref={main}
        className={styles.menu}
        role="menu"
        aria-label="会话操作"
        onKeyDown={(event) => {
          navigate(event, false);
        }}
        onPointerOver={(event) => {
          const item = (event.target as HTMLElement).closest('[role="menuitem"]');
          if (
            event.pointerType === 'mouse' &&
            item &&
            item !== moveButton.current &&
            !moves.current?.contains(document.activeElement)
          )
            setMoveOpen(false);
        }}
      >
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          onClick={() => {
            run(() => {
              onPatch({ pinned: session.pinnedAt === null });
            });
          }}
        >
          <Icon name="pin" size={16} />
          {session.pinnedAt === null ? '置顶' : '取消置顶'}
        </button>
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          onClick={() => {
            run(onRename);
          }}
        >
          <Icon name="edit" size={16} />
          重命名
        </button>
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          ref={moveButton}
          disabled={!canMove}
          aria-haspopup="menu"
          aria-expanded={moveOpen}
          onPointerEnter={(event) => {
            const box = main.current?.getBoundingClientRect();
            if (
              canMove &&
              event.pointerType === 'mouse' &&
              box &&
              (box.left >= box.width + gutter ||
                document.documentElement.clientWidth - box.right >= box.width + gutter)
            )
              openMoves(false);
          }}
          onClick={() => {
            openMoves(true);
          }}
        >
          <Icon name="folder" size={16} />
          移至项目
          <Icon name="chevronRight" size={14} />
        </button>
        <a
          role="menuitem"
          tabIndex={-1}
          href={`${endpoint}/${session.id}?export`}
          download
          onClick={() => {
            run();
          }}
        >
          <Icon name="download" size={16} />
          导出 Markdown
        </a>
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          onClick={() => {
            run(() => {
              onPatch({ archived: session.archivedAt === null });
            });
          }}
        >
          <Icon name="archive" size={16} />
          {session.archivedAt === null ? '归档' : '恢复对话'}
        </button>
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          className={styles.danger}
          onClick={() => {
            run(onDelete);
          }}
        >
          <Icon name="trash" size={16} />
          删除
        </button>
      </div>
      {moveOpen && (
        <div
          ref={moves}
          className={styles.menu}
          role="menu"
          aria-label="移至项目"
          onKeyDown={(event) => {
            navigate(event, true);
          }}
        >
          {targets.map((project) => (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              key={project.id}
              title={project.name}
              onClick={() => {
                run(() => {
                  onPatch({ projectId: project.id });
                });
              }}
            >
              <span>{project.name}</span>
            </button>
          ))}
          {session.projectId !== null && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                run(() => {
                  onPatch({ projectId: null });
                });
              }}
            >
              <Icon name="folder" size={16} />
              移出当前项目
            </button>
          )}
          <button type="button" role="menuitem" tabIndex={-1} onClick={back}>
            <Icon name="chevronLeft" size={16} />
            返回会话菜单
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}
