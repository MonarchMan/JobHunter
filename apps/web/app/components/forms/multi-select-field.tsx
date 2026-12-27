'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { startupTrigger } from '../../../src/client/startup-clicks.js';
import { Icon } from '../ui-icon.js';
import type { SelectFieldOption } from './select-field-types.js';
import { optionContent, SelectFieldSizer } from './select-field-view.js';
import { positionPopup } from './select-popup.js';
import selectStyles from './select-field.module.css';
import styles from './multi-select-field.module.css';

/** 表单按同名字段提交；筛选场景默认空数组代表全部，必选场景不提供清空项。 */
interface MultiSelectFieldProperties {
  readonly name: string;
  readonly label: string;
  readonly allLabel?: string;
  readonly options: readonly Omit<SelectFieldOption, 'children'>[];
  readonly defaultValue?: readonly string[];
  readonly value?: readonly string[];
  readonly onValueChange?: (values: readonly string[]) => void;
  /** 指定后以单个隐藏字段提交拼接值，兼容使用逗号数组语法的既有查询。 */
  readonly separator?: string;
  readonly disabled?: boolean;
  readonly compact?: boolean;
  readonly required?: boolean;
  readonly maxSelected?: number;
}

/** 共用下拉样式的多选列表，首次打开才挂载选项，关闭不丢失当前选择。 */
export function MultiSelectField({
  name,
  label,
  allLabel = '全部',
  options,
  defaultValue = [],
  value,
  onValueChange,
  separator,
  disabled = false,
  compact = false,
  required = false,
  maxSelected,
}: MultiSelectFieldProperties): ReactElement {
  const [uncontrolled, setUncontrolled] = useState(defaultValue);
  const previousDefault = useRef(defaultValue);
  const [prepared, setPrepared] = useState(false);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const popupId = useId();
  const selectedOptions = options.filter((option) =>
    (value ?? uncontrolled).includes(option.value),
  );
  const selected = selectedOptions.map((option) => option.value);
  const choices = required ? options : [{ value: null, label: allLabel }, ...options];
  const summary =
    selectedOptions.length === 0
      ? allLabel
      : selectedOptions.length === 1
        ? (selectedOptions[0]?.label ?? allLabel)
        : `已选 ${String(selectedOptions.length)} 项`;

  useEffect(() => {
    // 同一筛选条件自动刷新可能传入新数组，内容相同不能覆盖尚未提交的选择。
    if (
      defaultValue.length === previousDefault.current.length &&
      defaultValue.every((item, index) => item === previousDefault.current[index])
    )
      return;
    previousDefault.current = defaultValue;
    setUncontrolled(defaultValue);
  }, [defaultValue]);

  useLayoutEffect(() => {
    const button = trigger.current;
    const element = popup.current;
    if (!open || !button || !element) return;
    if (disabled) {
      element.hidePopover();
      return;
    }
    const position = (): void => {
      positionPopup(button, element);
    };
    position();
    (
      element.querySelector<HTMLButtonElement>('[role="option"][aria-selected="true"]') ??
      element.querySelector<HTMLButtonElement>('[role="option"]')
    )?.focus({ preventScroll: true });
    const observer = new ResizeObserver(position);
    observer.observe(button);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open, disabled, prepared]);

  /** 空值清除所有选择；其余选项独立反选，按目录顺序提交。 */
  function choose(optionValue: string | null): void {
    const next =
      optionValue === null
        ? []
        : options
            .filter((option) =>
              option.value === optionValue
                ? !selected.includes(optionValue)
                : selected.includes(option.value),
            )
            .map((option) => option.value);
    if (value === undefined) setUncontrolled(next);
    onValueChange?.(next);
  }

  return (
    <>
      {separator === undefined ? (
        selected.map((item) => (
          <input key={item} type="hidden" name={name} value={item} disabled={disabled} />
        ))
      ) : (
        <input type="hidden" name={name} value={selected.join(separator)} disabled={disabled} />
      )}
      <button
        {...startupTrigger(trigger)}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-controls={popupId}
        aria-expanded={open}
        aria-required={required || undefined}
        aria-autocomplete="none"
        disabled={disabled}
        title={selectedOptions.map((option) => option.label).join('、') || allLabel}
        popoverTarget={popupId}
        data-authored-select-trigger
        data-state={open ? 'open' : 'closed'}
        className={[
          selectStyles.trigger,
          styles.trigger,
          compact ? selectStyles.compact : undefined,
        ]
          .filter(Boolean)
          .join(' ')}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) popup.current?.showPopover();
          }
        }}
      >
        <span>{summary}</span>
        <SelectFieldSizer
          options={[
            ...options,
            { value: '', label: `已选 ${String(options.length)} 项` },
            { value: '', label: allLabel },
          ]}
          className={styles.sizer}
        />
        <span className={selectStyles.icon} aria-hidden="true">
          <Icon name="chevronDown" />
        </span>
      </button>
      <div
        ref={popup}
        id={popupId}
        popover="auto"
        role="listbox"
        aria-label={label}
        aria-multiselectable="true"
        data-authored-select-content
        className={[selectStyles.content, styles.popup].filter(Boolean).join(' ')}
        onBeforeToggle={(event) => {
          if (event.newState === 'open' && trigger.current) {
            setPrepared(true);
            positionPopup(trigger.current, event.currentTarget);
          }
        }}
        onToggle={(event) => {
          setOpen(event.newState === 'open');
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' || event.key === 'Tab') {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
            }
            event.currentTarget.hidePopover();
            trigger.current?.focus();
            return;
          }
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
          const items = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'),
          );
          const index = items.findIndex((item) => item === document.activeElement);
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? items.length - 1
                : Math.max(
                    0,
                    Math.min(items.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)),
                  );
          event.preventDefault();
          items[next]?.focus();
        }}
      >
        {prepared
          ? choices.map((option) => {
              const checked =
                option.value === null ? selected.length === 0 : selected.includes(option.value);
              // 边界项保留键盘焦点，不能通过鼠标或键盘取消最后一项或超额选择。
              const locked =
                option.value !== null &&
                (checked
                  ? required && selected.length === 1
                  : maxSelected !== undefined && selected.length >= maxSelected);
              return (
                <button
                  key={option.value === null ? 'clear' : `option:${option.value}`}
                  type="button"
                  role="option"
                  aria-selected={checked}
                  aria-disabled={locked || undefined}
                  title={option.label}
                  tabIndex={-1}
                  className={styles.option}
                  onClick={() => {
                    if (!locked) choose(option.value);
                  }}
                >
                  <span className={styles.checkbox} aria-hidden="true">
                    {checked ? <Icon name="check" size={12} /> : null}
                  </span>
                  <span className={styles.optionLabel}>
                    {option.value === null ? option.label : optionContent(option)}
                  </span>
                </button>
              );
            })
          : null}
      </div>
    </>
  );
}
