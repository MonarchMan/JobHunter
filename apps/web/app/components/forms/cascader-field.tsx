'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { startupTrigger } from '../../../src/client/startup-clicks.js';
import { Icon } from '../ui-icon.js';
import { isNarrowCascader, positionCascader, revealOption } from './cascader-layout.js';
import type { SelectFieldOption, SelectFieldProperties } from './select-field-types.js';
import { optionContent, selectedPath, selectLabel, SelectFieldSizer } from './select-field-view.js';
import common from './select-field.module.css';
import styles from './cascader-field.module.css';

/** 菜单按当前选项重建，外部刷新后失效的父项不能继续选取旧子项。 */
function levelsFor(
  options: readonly SelectFieldOption[],
  path: readonly string[],
): { items: readonly SelectFieldOption[]; parent?: SelectFieldOption }[] {
  const levels: { items: readonly SelectFieldOption[]; parent?: SelectFieldOption }[] = [
    { items: options },
  ];
  for (const key of path) {
    const parent = options.find((option) => option.value === key);
    if (!parent?.children?.length) break;
    options = parent.children;
    levels.push({ items: options, parent });
  }
  return levels;
}

/** 浏览路径与已提交值独立；首次展开才挂载面板，所有层共用一个顶层弹出区。 */
export function CascaderField({
  name,
  label,
  options,
  value,
  defaultValue = '',
  onValueChange,
  disabled = false,
  compact = false,
  columns = false,
}: SelectFieldProperties & {
  /** 各级平分触发框宽度，适用于标签较短、选择框较宽的表单。 */
  readonly columns?: boolean;
}): ReactElement {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [local, setLocal] = useState(defaultValue);
  const [path, setPath] = useState<readonly string[] | null>(null);
  const selected = value ?? local;
  const display = selectLabel(options, selected);
  const levels = path ? levelsFor(options, path) : [];
  const selection = path ? selectedPath(options, selected) : [];
  const hover = useRef<number | undefined>(undefined);
  // undefined 表示鼠标浏览不移焦，null 表示聚焦选中或首个选项，返回时记录原父项。
  const focusTarget = useRef<string | null | undefined>(undefined);

  function cancelHover(): void {
    window.clearTimeout(hover.current);
    hover.current = undefined;
  }

  useEffect(() => {
    setLocal(defaultValue);
  }, [defaultValue]);

  useLayoutEffect(() => {
    const button = trigger.current;
    const popup = layer.current;
    if (!button || !popup || !path) return;
    if (disabled) {
      popup.hidePopover();
      return;
    }
    // 1、定位后再恢复焦点，不触发外部表单或页面滚动。
    positionCascader(button, popup, focusTarget.current !== undefined);
    const panel = popup.lastElementChild;
    if (panel instanceof HTMLElement && focusTarget.current !== undefined) {
      const targets = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-value]'));
      const item =
        targets.find((target) => target.dataset.value === (focusTarget.current ?? selected)) ??
        targets[0];
      if (item) {
        revealOption(panel, item);
        item.focus({ preventScroll: true });
      }
    }
    focusTarget.current = undefined;
    const reposition = (): void => {
      positionCascader(button, popup, false);
    };
    const observer = new ResizeObserver(reposition);
    observer.observe(button);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      cancelHover();
      observer.disconnect();
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [path, options, disabled, selected, columns]);

  /** 2、只有确认叶子时提交，返回、关闭以及悬停均保留原值。 */
  function close(): void {
    layer.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }

  function enter(depth: number, option: SelectFieldOption): void {
    cancelHover();
    if (!path) return;
    if (option.children?.length) {
      focusTarget.current = null;
      setPath([...path.slice(0, depth), option.value]);
      return;
    }
    close();
    if (selected === option.value) return;
    if (value === undefined) setLocal(option.value);
    onValueChange?.(option.value);
  }

  function back(depth: number): void {
    if (!path || !depth) return;
    cancelHover();
    focusTarget.current = path[depth - 1];
    setPath(path.slice(0, depth - 1));
  }

  /** 指针经过相邻选项时延迟切换，同一行内移动不重置计时。 */
  function preview(depth: number, option: SelectFieldOption, row: HTMLButtonElement): void {
    if (!path || hover.current !== undefined || layer.current?.hasAttribute('data-single')) return;
    if (path[depth] === option.value || (!option.children?.length && !path[depth])) return;
    hover.current = window.setTimeout(() => {
      hover.current = undefined;
      // 更换子面板前把即将消失的焦点留在父项，避免方向键和 Esc 失效。
      const focused = document.activeElement;
      if (layer.current?.contains(focused) && !row.parentElement?.contains(focused)) {
        row.focus({ preventScroll: true });
      }
      const prefix = path.slice(0, depth);
      setPath(option.children?.length ? [...prefix, option.value] : prefix);
    }, 150);
  }

  /** 键盘在当前面板内移动，左右键逐层进入和返回。 */
  function navigate(event: KeyboardEvent<HTMLDivElement>, depth: number): void {
    if (event.nativeEvent.isComposing) return;
    cancelHover();
    if (event.key === 'Tab') {
      close();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') return;
    const panel = event.currentTarget;
    const items = Array.from(panel.querySelectorAll<HTMLButtonElement>('[role="option"]')).filter(
      (item) => item.offsetHeight > 0,
    );
    const index = items.findIndex((item) => item === document.activeElement);
    const target = items[index];
    if (!target) return;
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : event.key === 'ArrowDown'
            ? (index + 1) % items.length
            : event.key === 'ArrowUp'
              ? (index + items.length - 1) % items.length
              : null;
    if (next !== null) {
      const item = items[next];
      if (item) {
        revealOption(panel, item);
        item.focus({ preventScroll: true });
      }
    } else if (event.key === 'ArrowRight') {
      if (target.hasAttribute('data-parent')) target.click();
    } else if (event.key === 'ArrowLeft') back(depth);
    else if (event.key === 'Escape') close();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <>
      <input type="hidden" name={name} value={selected} />
      <button
        {...startupTrigger(trigger)}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={path !== null}
        aria-controls={path ? `${id}-${String(levels.length - 1)}` : undefined}
        disabled={disabled}
        popoverTarget={id}
        data-authored-select-trigger
        data-state={path ? 'open' : 'closed'}
        title={display}
        className={[common.trigger, compact && common.compact].filter(Boolean).join(' ')}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            layer.current?.showPopover();
          }
        }}
      >
        <span>{display}</span>
        <SelectFieldSizer options={options} />
        <span className={common.icon} aria-hidden="true">
          <Icon name="chevronDown" />
        </span>
      </button>
      <div
        id={id}
        ref={layer}
        popover="auto"
        data-columns={columns || undefined}
        className={styles.layer}
        onToggle={(event) => {
          cancelHover();
          if (event.newState === 'open') {
            // 顶层弹出区真正可见后才测量并聚焦，避免鼠标首次打开时仍处于隐藏状态。
            focusTarget.current = null;
            const parents = selectedPath(options, selected).slice(0, -1);
            setPath(!selected && isNarrowCascader() ? [] : parents.map((item) => item.value));
          } else {
            setPath(null);
            if (document.activeElement === document.body)
              trigger.current?.focus({ preventScroll: true });
          }
        }}
      >
        {levels.map(({ items, parent }, depth) => (
          <div
            key={JSON.stringify(path?.slice(0, depth))}
            id={`${id}-${String(depth)}`}
            role="listbox"
            aria-label={parent ? `${label}：${parent.label}` : label}
            data-authored-select-content
            className={[common.content, styles.panel].join(' ')}
            onKeyDown={(event) => {
              navigate(event, depth);
            }}
          >
            {parent && (
              <button
                type="button"
                role="option"
                aria-selected={false}
                tabIndex={-1}
                className={[common.item, styles.option, styles.back].join(' ')}
                onClick={() => {
                  back(depth);
                }}
              >
                <Icon name="chevronLeft" size={14} />
                <span>返回{depth === 1 ? label : '上一级'}</span>
              </button>
            )}
            {items.map((option) => {
              const branch = Boolean(option.children?.length);
              const checked = selection[depth] === option;
              return (
                <button
                  type="button"
                  key={option.value}
                  role="option"
                  aria-selected={checked}
                  data-value={option.value}
                  data-parent={branch || undefined}
                  data-branch={(branch && option.value === path?.[depth]) || undefined}
                  className={[common.item, styles.option].join(' ')}
                  tabIndex={-1}
                  title={option.label}
                  onPointerMove={(event) => {
                    if (event.pointerType === 'mouse') preview(depth, option, event.currentTarget);
                  }}
                  onPointerLeave={cancelHover}
                  onClick={() => {
                    enter(depth, option);
                  }}
                >
                  <span>{optionContent(option)}</span>
                  {(branch || checked) && (
                    <span className={common.indicator} aria-hidden="true">
                      {branch && checked && <Icon name="check" size={15} />}
                      <Icon name={branch ? 'chevronRight' : 'check'} size={15} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}
