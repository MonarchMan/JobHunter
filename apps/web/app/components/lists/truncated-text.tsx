'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import styles from './truncated-text.module.css';

/** 文本通过公共悬停提示展示全文或补充信息，不设置 title，避免叠加原生提示。 */
export function TruncatedText({
  value,
  className = '',
  focusable = true,
  tooltip = value,
}: Readonly<{
  value: string;
  className?: string;
  focusable?: boolean;
  tooltip?: string;
}>): ReactElement {
  return (
    <span
      className={[styles.root, className].filter(Boolean).join(' ')}
      tabIndex={focusable ? 0 : undefined}
      role="group"
      data-truncated-text={focusable ? 'self' : 'link'}
      data-tooltip={tooltip === value ? undefined : tooltip}
      aria-label={tooltip === value ? value : `${value}，${tooltip}`}
    >
      <span className={styles.value} aria-hidden="true">
        {value}
      </span>
    </span>
  );
}

/** 鼠标对应文本本身，键盘还可通过外层链接触发提示。 */
function trigger(target: EventTarget | null, keyboard = false): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  return (
    target.closest<HTMLElement>('[data-truncated-text]') ??
    (keyboard && target.matches('a, button')
      ? target.querySelector<HTMLElement>('[data-truncated-text="link"]')
      : null)
  );
}

/** 各表共用一个提示，监听器和定时器数量不随行数增长。 */
export function TextTooltipHost(): ReactElement | null {
  const [panel, setPanel] = useState<{ anchor: HTMLElement; dismiss: () => void } | null>(null);
  useEffect(() => {
    let timer: number | undefined;
    let focused: HTMLElement | null = null;
    let active: HTMLElement | null = null;
    let hovered: HTMLElement | null = null;
    function show(next: HTMLElement | null): void {
      window.clearTimeout(timer);
      if (!hovered?.isConnected) hovered = null;
      active = next?.isConnected ? next : null;
      setPanel(active ? { anchor: active, dismiss: detach } : null);
    }
    function detach(): void {
      if (active?.isConnected) return;
      focused = null;
      if (!hovered?.isConnected) hovered = null;
      active = null;
      setPanel(null);
    }
    function enter(event: PointerEvent): void {
      if (event.pointerType === 'touch') return;
      const next = trigger(event.target);
      if (!next || next === hovered) return;
      hovered = next;
      window.clearTimeout(timer);
      if (active === next) return;
      // 指针直接进入另一个单元格时，不让旧提示在下一段悬停延时里挡住文字。
      if (active && active !== focused) show(null);
      timer = window.setTimeout(() => {
        show(next);
      }, 1000);
    }
    function leave(event: PointerEvent): void {
      if (!hovered || event.pointerType === 'touch' || trigger(event.relatedTarget) === hovered)
        return;
      hovered = null;
      window.clearTimeout(timer);
      // 允许指针跨越提示与文本之间的间隙以选取提示内容。
      if (active && focused !== active)
        timer = window.setTimeout(() => {
          show(null);
        }, 250);
    }
    function focus(): void {
      const target = document.activeElement;
      if (!target?.matches(':focus-visible')) return;
      focused = trigger(target, true);
      if (focused) show(focused);
    }
    function blur(): void {
      if (focused && focused === active && hovered !== active) show(null);
      focused = null;
    }
    function escape(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || !active?.isConnected) return;
      // 在详情弹窗前处理 Escape，先关闭提示。
      event.preventDefault();
      event.stopPropagation();
      show(null);
    }
    focus();
    document.addEventListener('pointerover', enter, true);
    document.addEventListener('pointerout', leave, true);
    document.addEventListener('focusin', focus, true);
    document.addEventListener('focusout', blur, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerover', enter, true);
      document.removeEventListener('pointerout', leave, true);
      document.removeEventListener('focusin', focus, true);
      document.removeEventListener('focusout', blur, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, []);
  return panel ? createPortal(<TextTooltip {...panel} />, panel.anchor) : null;
}

/** 挂在触发值内以保留弹窗和可访问语义，只有当前提示参与测量。 */
function TextTooltip({
  anchor,
  dismiss,
}: {
  anchor: HTMLElement;
  dismiss: () => void;
}): ReactElement {
  const popup = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = popup.current;
    if (!element) return;
    /** 顶层提示绕开表格 overflow；以原值中心定位，靠近视口边缘时收窄换行。 */
    const position = (): void => {
      if (!anchor.isConnected) {
        dismiss();
        return;
      }
      const bounds = anchor.getBoundingClientRect();
      const center = bounds.left + bounds.width / 2;
      const available = Math.min(center, window.innerWidth - center) - 12;
      if (available <= 0 || bounds.bottom < 0 || bounds.top > window.innerHeight) {
        if (element.matches(':popover-open')) element.hidePopover();
        return;
      }
      element.style.maxWidth = `${String(Math.min(384, available * 2))}px`;
      if (!element.matches(':popover-open')) element.showPopover();
      const size = element.getBoundingClientRect();
      element.style.left = `${String(center - size.width / 2)}px`;
      const below = bounds.bottom + 7;
      element.style.top = `${String(below + size.height <= window.innerHeight - 12 ? below : Math.max(12, bounds.top - size.height - 7))}px`;
    };

    function update(): void {
      if (!element) return;
      element.textContent = anchor.dataset.tooltip ?? anchor.getAttribute('aria-label');
      position();
    }
    update();
    const changes = new MutationObserver(update);
    changes.observe(anchor, { attributes: true, attributeFilter: ['aria-label', 'data-tooltip'] });
    const observer = new ResizeObserver(position);
    observer.observe(anchor);
    observer.observe(element);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      changes.disconnect();
      observer.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      if (element.matches(':popover-open')) element.hidePopover();
    };
  }, [anchor, dismiss]);
  return (
    <span
      ref={popup}
      popover="manual"
      className={styles.tooltip}
      role="tooltip"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    />
  );
}
