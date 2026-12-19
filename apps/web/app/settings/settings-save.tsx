'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import { useToast } from '../components/toast-provider.js';
import { Icon } from '../components/ui-icon.js';
import styles from './settings.module.css';

/** 每个表单自行管理草稿与保存基准，页面只协调校验和提交。 */
interface PendingChange {
  form: RefObject<HTMLFormElement | null>;
  save: () => Promise<void>;
  restart: boolean;
}

interface SettingsActions {
  register: (label: string, change: PendingChange | null) => void;
  dirty: boolean;
  saving: boolean;
  save: () => Promise<void>;
}

const SettingsContext = createContext<SettingsActions | null>(null);

/** 只拦截离开设置页的操作，目录定位、打开新标签和下载不影响当前草稿。 */
function useLeaveConfirmation(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const confirmLeave = (): boolean => window.confirm('设置尚未保存，确定放弃修改并离开吗？');
    const onClick = (event: MouseEvent): void => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest<HTMLAnchorElement>('a[href]');
      if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self'))
        return;
      if (
        link.origin === location.origin &&
        link.pathname !== location.pathname &&
        !confirmLeave()
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    // 客户端路由的同文档后退不会触发 beforeunload，在历史项切换前确认。
    const navigation =
      'navigation' in window && window.navigation instanceof EventTarget ? window.navigation : null;
    const onTraverse = (event: Event): void => {
      const move = event as Event & {
        navigationType: string;
        destination: { url: string; sameDocument: boolean };
      };
      if (
        move.navigationType === 'traverse' &&
        move.cancelable &&
        move.destination.sameDocument &&
        new URL(move.destination.url).pathname !== location.pathname &&
        !confirmLeave()
      )
        event.preventDefault();
    };
    const onUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };
    document.addEventListener('click', onClick, true);
    navigation?.addEventListener('navigate', onTraverse);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('click', onClick, true);
      navigation?.removeEventListener('navigate', onTraverse);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [dirty]);
}

/** 允许分区独立流式加载。只在首个草稿产生或最后一个草稿消失时更新页面。 */
export function SettingsSaveProvider({ children }: { children: ReactNode }): ReactElement {
  const changes = useRef(new Map<string, PendingChange>());
  const submitting = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();
  useLeaveConfirmation(dirty);

  const register = useCallback((label: string, change: PendingChange | null): void => {
    const pending = changes.current;
    const wasDirty = pending.size > 0;
    if (change) pending.set(label, change);
    else pending.delete(label);
    const hasChanges = pending.size > 0;
    if (wasDirty !== hasChanges) setDirty(hasChanges);
  }, []);

  const save = async (): Promise<void> => {
    const pending = [...changes.current];
    if (submitting.current || !pending.length) return;
    // 1、先校验所有改动，避免无效输入导致其他分区提前写入。
    for (const [, change] of pending) {
      if (!change.form.current?.reportValidity()) return;
    }
    submitting.current = true;
    setSaving(true);
    try {
      // 2、按组记录结果，已成功的表单更新各自的基准，重试时只会提交剩余草稿。
      const failures: string[] = [];
      let restart = false;
      for (const [label, change] of pending) {
        try {
          await change.save();
          restart ||= change.restart;
        } catch (error) {
          failures.push(label + '：' + (error instanceof Error ? error.message : '保存失败。'));
        }
      }
      const reminder = restart ? '运行设置将在重启 JobHunter 后生效。' : '';
      if (failures.length) {
        const partial = failures.length < pending.length ? '部分设置已保存。' : '';
        showToast(partial + failures.join(' ') + reminder, 'error');
      } else showToast('设置已保存。' + reminder);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  return (
    <SettingsContext.Provider value={{ register, dirty, saving, save }}>
      {children}
    </SettingsContext.Provider>
  );
}

/** 只在设置布局内使用，避免表单在没有保存入口时静默丢失。 */
function useSettingsActions(): SettingsActions {
  const actions = useContext(SettingsContext);
  if (!actions) throw new Error('设置表单缺少保存入口。');
  return actions;
}

/** 在布局提交后登记最新输入。表单提交和两个按钮走同一条保存路径。 */
export function useSettingsForm(
  label: string,
  dirty: boolean,
  commit: () => Promise<void>,
  restart = false,
): {
  ref: RefObject<HTMLFormElement | null>;
  inert: boolean;
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
} {
  const { register, saving, save } = useSettingsActions();
  const ref = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    register(label, dirty ? { form: ref, save: commit, restart } : null);
  });
  useLayoutEffect(() => {
    return () => {
      register(label, null);
    };
  }, [label, register]);
  return {
    ref,
    inert: saving,
    onSubmit(event) {
      event.preventDefault();
      void save();
    },
  };
}

/** 底部始终保留主按钮，宽屏目录只在存在草稿时显示图标入口。 */
export function SettingsSaveButton({
  shortcut = false,
}: {
  shortcut?: boolean;
}): ReactElement | null {
  const { dirty, saving, save } = useSettingsActions();
  if (shortcut && !dirty) return null;
  return (
    <div className={shortcut ? styles.shortcut : styles.saveBar}>
      <button
        type="button"
        className={shortcut ? styles.quickSave : 'button-primary'}
        aria-label={shortcut ? '快捷保存设置' : '保存设置'}
        aria-busy={saving}
        disabled={!dirty || saving}
        onClick={() => void save()}
        data-truncated-text={shortcut || undefined}
        data-tooltip={shortcut ? '保存设置' : undefined}
      >
        {shortcut ? (
          <>
            <Icon name={saving ? 'refresh' : 'save'} size={18} />
            <span data-tooltip-container />
          </>
        ) : saving ? (
          '保存中…'
        ) : (
          '保存设置'
        )}
      </button>
    </div>
  );
}
