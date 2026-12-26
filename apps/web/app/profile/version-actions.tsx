'use client';

import type { CandidateProfileData } from '@jobhunter/user/domain';
import { useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { useToast } from '../components/toast-provider.js';
import { Icon } from '../components/ui-icon.js';
import { ResumeDeletion } from './resume-deletion.js';
import styles from './version-actions.module.css';

/** 操作始终绑定已保存的当前版本，不读取编辑草稿或历史版本。 */
export function VersionActions({
  profile,
  resumeDocumentId,
}: {
  readonly profile: CandidateProfileData;
  readonly resumeDocumentId: string | null;
}): ReactElement {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { showToast } = useToast();

  useLayoutEffect(() => {
    const panel = menu.current;
    const button = trigger.current;
    if (!open || !panel || !button) return;
    // 版本区位于页面底部，按菜单实际高度决定向上或向下展开。
    panel.dataset.above = String(button.getBoundingClientRect().top > panel.offsetHeight + 12);
    panel.querySelector('button')?.focus({ preventScroll: true });
    const dismiss = (event: PointerEvent): void => {
      if (!(event.target instanceof Node)) return;
      if (!menu.current?.contains(event.target) && !trigger.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
    };
  }, [open]);

  /** 仅在用户主动复制时序列化有效资料，不附加导入位置和版本元数据。 */
  const copyProfile = async (): Promise<void> => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
    try {
      await navigator.clipboard.writeText(JSON.stringify(profile, null, 2));
      showToast('已复制当前版本的资料 JSON。');
    } catch {
      showToast('复制失败，请检查浏览器的剪贴板权限。', 'error');
    }
  };

  return (
    <div className={styles.actions}>
      <button
        ref={trigger}
        type="button"
        className={styles.trigger}
        aria-label="当前版本更多操作"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Icon name="more" size={19} />
      </button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label="当前版本操作"
          className={styles.menu}
          onKeyDown={(event) => {
            if (event.key === 'Escape' || event.key === 'Tab') {
              if (event.key === 'Escape') event.preventDefault();
              setOpen(false);
              trigger.current?.focus({ preventScroll: true });
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const items = Array.from(event.currentTarget.querySelectorAll('button'));
              const index = items.findIndex((item) => item === document.activeElement);
              const offset = event.key === 'ArrowDown' ? 1 : -1;
              items[(index + offset + items.length) % items.length]?.focus();
            }
          }}
        >
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => void copyProfile()}>
            <Icon name="copy" size={16} />
            复制资料 JSON
          </button>
          {resumeDocumentId && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={styles.remove}
              onClick={() => {
                setOpen(false);
                trigger.current?.focus({ preventScroll: true });
                setDeleting(true);
              }}
            >
              <Icon name="trash" size={16} />
              删除简历及关联数据
            </button>
          )}
        </div>
      )}
      {deleting && resumeDocumentId && (
        <ResumeDeletion
          resumeDocumentId={resumeDocumentId}
          onClose={() => {
            setDeleting(false);
            trigger.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </div>
  );
}
