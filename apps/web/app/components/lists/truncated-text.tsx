'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { observeTableTextSelection } from './table-text-selection.js';
import styles from './truncated-text.module.css';

/** 文本通过公共悬停提示展示全文或补充信息，不设置 title，避免叠加原生提示。 */
export function TruncatedText({
  value,
  className = '',
  tooltip = value,
}: Readonly<{
  value: string;
  className?: string;
  tooltip?: string;
}>): ReactElement {
  // 同一段文字直接由焦点元素裁切，含补充信息时保留独立的可访问名称。
  const simple = value === tooltip;
  return (
    <span
      className={[styles.root, simple && styles.value, className].filter(Boolean).join(' ')}
      tabIndex={0}
      role="group"
      data-truncated-text
      data-tooltip={simple ? undefined : tooltip}
      aria-label={simple ? value : `${value}，${tooltip}`}
    >
      {simple ? (
        value
      ) : (
        <span className={styles.value} aria-hidden="true">
          {value}
        </span>
      )}
      <span data-tooltip-container />
    </span>
  );
}

/** 文字和带补充说明的控件均以焦点元素为锚点。 */
function trigger(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element
    ? target.closest<HTMLElement>('[data-truncated-text], [data-tooltip]')
    : null;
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
      if (active?.isConnected && trigger(active) === active) return;
      focused = null;
      if (!hovered?.isConnected) hovered = null;
      active = null;
      setPanel(null);
    }
    function enter(event: PointerEvent): void {
      if (event.pointerType === 'touch' || event.buttons !== 0) return;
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
      focused = trigger(target);
      if (focused) show(focused);
    }
    function blur(): void {
      if (focused && focused === active && hovered !== active) show(null);
      focused = null;
    }
    function pointerDown(event: PointerEvent): void {
      // 触屏没有悬停，仅为明确支持点按的控件展示说明。再次点按或触碰其他区域收起。
      if (event.pointerType === 'touch') {
        const next = trigger(event.target);
        if (next?.hasAttribute('data-tooltip-on-tap')) {
          show(active === next ? null : next);
          return;
        }
        if (active?.hasAttribute('data-tooltip-on-tap')) show(null);
      }
      // 用户从单元格开始选字时，清除等待中的提示。提示内的文字可以继续选择。
      if (
        event.target instanceof Element &&
        event.target.closest('td, th') &&
        !event.target.closest('[role="tooltip"]')
      )
        show(null);
    }
    function escape(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || !active?.isConnected) return;
      // 在详情弹窗前处理 Escape，先关闭提示。
      event.preventDefault();
      event.stopPropagation();
      show(null);
    }
    focus();
    const stopTableSelection = observeTableTextSelection(document);
    document.addEventListener('pointerover', enter, true);
    document.addEventListener('pointerout', leave, true);
    document.addEventListener('pointerdown', pointerDown, true);
    document.addEventListener('focusin', focus, true);
    document.addEventListener('focusout', blur, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      stopTableSelection();
      window.clearTimeout(timer);
      document.removeEventListener('pointerover', enter, true);
      document.removeEventListener('pointerout', leave, true);
      document.removeEventListener('pointerdown', pointerDown, true);
      document.removeEventListener('focusin', focus, true);
      document.removeEventListener('focusout', blur, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, []);
  // Portal 使用独立的空节点，避免与 React 管理的触发文字争用子节点。
  const container = panel?.anchor.querySelector('[data-tooltip-container]');
  return panel && container ? createPortal(<TextTooltip {...panel} />, container) : null;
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
    /** 表格提示保持居中，靠右的控件允许提示沿右边缘向左展开。 */
    const position = (): void => {
      // 操作完成后按钮仍在原位，但禁用原因和提示容器可能已经被移除。
      if (!anchor.isConnected || trigger(anchor) !== anchor) {
        dismiss();
        return;
      }
      const bounds = anchor.getBoundingClientRect();
      const center = bounds.left + bounds.width / 2;
      const alignEnd = anchor.dataset.tooltipAlign === 'end';
      const available = Math.min(center, window.innerWidth - center) - 12;
      if (available <= 0 || bounds.bottom < 0 || bounds.top > window.innerHeight) {
        if (element.matches(':popover-open')) element.hidePopover();
        return;
      }
      element.style.maxWidth = `${String(Math.min(384, alignEnd ? window.innerWidth - 24 : available * 2))}px`;
      if (!element.matches(':popover-open')) element.showPopover();
      const size = element.getBoundingClientRect();
      const left = alignEnd
        ? Math.max(12, Math.min(bounds.right, window.innerWidth - 12) - size.width)
        : center - size.width / 2;
      element.style.left = `${String(left)}px`;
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
