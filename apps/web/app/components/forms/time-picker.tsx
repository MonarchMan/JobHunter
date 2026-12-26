'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import styles from './time-picker.module.css';

/** 抽屉内以可滚动的正文为边界，普通表单则预留吸顶目录和底部导航。 */
function fitPanel(anchor: HTMLElement, panel: HTMLElement): () => void {
  let viewport = anchor.parentElement;
  while (viewport && !/^(auto|scroll)$/.test(getComputedStyle(viewport).overflowY)) {
    viewport = viewport.parentElement;
  }
  const { offsetHeight: fullHeight, offsetWidth: width } = panel;
  const position = (event?: Event): void => {
    // 时分列表的滚动不改变时间框的位置。
    if (event?.target instanceof Node && panel.contains(event.target)) return;
    const box = anchor.getBoundingClientRect();
    const bounds = viewport?.getBoundingClientRect();
    const style = getComputedStyle(anchor);
    const top = bounds?.top ?? Number.parseFloat(style.scrollMarginTop);
    const bottom =
      bounds?.bottom ?? window.innerHeight - Number.parseFloat(style.scrollMarginBottom);
    const left = bounds?.left ?? 0;
    const right = bounds?.right ?? window.innerWidth;
    const above = box.top - top - 8;
    const below = bottom - box.bottom - 8;
    // 手机横屏时，吸顶目录和底栏之间可能只剩一行数字的高度，优先向侧面展开。
    const toRight = right - box.right >= width + 12;
    if (Math.max(above, below) < 120 && (toRight || box.left - left >= width + 12)) {
      const height = Math.min(fullHeight, Math.max(0, bottom - top - 8));
      const y = Math.max(top + 4, Math.min(box.top, bottom - height - 4));
      panel.style.maxHeight = `${String(height)}px`;
      panel.style.inset = `${String(y - box.top)}px auto auto ${String(toRight ? box.width + 6 : -width - 6)}px`;
      return;
    }
    const upward = below < fullHeight && above > below;
    panel.style.maxHeight = `${String(Math.max(0, upward ? above : below))}px`;
    const offset = Math.min(0, box.right - width - left - 8);
    panel.style.inset = upward
      ? `auto ${String(offset)}px calc(100% + 6px) auto`
      : `calc(100% + 6px) ${String(offset)}px auto auto`;
  };
  position();
  window.addEventListener('resize', position);
  window.addEventListener('scroll', position, true);
  return () => {
    window.removeEventListener('resize', position);
    window.removeEventListener('scroll', position, true);
  };
}

/** 单个 HH:mm 时间框，支持直接输入和面板选择，提交本地时间而不转换时区。 */
export function TimePicker({
  label,
  value,
  onChange,
  disabled = false,
  name,
}: Readonly<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  name?: string;
}>): ReactElement {
  const [hour = '00', minute = '00'] = value.split(':');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  useLayoutEffect(() => {
    if (!open || disabled || !root.current || !panel.current) return;
    const cleanup = fitPanel(root.current, panel.current);
    // 只滚动时分两列，避免选中项接近末尾时把外层页面或抽屉一起卷走。
    const selected = panel.current.querySelectorAll<HTMLElement>('[aria-pressed="true"]');
    selected.forEach((button) => {
      const list = button.parentElement;
      if (list) list.scrollTop = button.offsetTop - (list.clientHeight - button.offsetHeight) / 2;
    });
    selected[0]?.focus({ preventScroll: true });
    return cleanup;
  }, [open, disabled]);
  useEffect(() => {
    if (!open || disabled) return;
    const outside = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      input.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open, disabled]);
  return (
    <div
      ref={root}
      className={styles.picker}
      role="group"
      aria-label={label}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <input
        ref={input}
        name={name}
        aria-label={label}
        value={draft}
        disabled={disabled}
        inputMode="numeric"
        maxLength={5}
        placeholder="HH:mm"
        pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          if (/^([01]\d|2[0-3]):[0-5]\d$/.test(next)) onChange(next);
        }}
        onBlur={() => {
          setDraft(value);
        }}
      />
      <button
        className={styles.trigger}
        type="button"
        disabled={disabled}
        aria-label={`选择${label}`}
        aria-expanded={open && !disabled}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(!open);
        }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 6v6l4 2" />
        </svg>
      </button>
      {open && !disabled && (
        <div ref={panel} className={styles.panel} role="dialog" aria-label={`选择${label}`}>
          {(['小时', '分钟'] as const).map((part) => (
            <div key={part} className={styles.column}>
              <span>{part}</span>
              <div className={styles.options} role="group" aria-label={part}>
                {Array.from({ length: part === '小时' ? 24 : 60 }, (_, index) => {
                  const text = String(index).padStart(2, '0');
                  return (
                    <button
                      key={text}
                      type="button"
                      aria-pressed={text === (part === '小时' ? hour : minute)}
                      tabIndex={text === (part === '小时' ? hour : minute) ? 0 : -1}
                      onKeyDown={(event) => {
                        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                        event.preventDefault();
                        const next =
                          event.key === 'ArrowDown'
                            ? event.currentTarget.nextElementSibling
                            : event.currentTarget.previousElementSibling;
                        if (next instanceof HTMLElement) next.focus();
                      }}
                      onClick={() => {
                        onChange(part === '小时' ? `${text}:${minute}` : `${hour}:${text}`);
                        if (part === '分钟') {
                          setOpen(false);
                          input.current?.focus();
                        }
                      }}
                    >
                      {text}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
