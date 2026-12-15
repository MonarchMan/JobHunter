import type { RefObject } from 'react';

// 只有明确标记的本地操作可暂存，链接、表单提交和写入按钮保持原行为。
const selector =
  'button[type="button"][data-startup-click],input[type="checkbox"][data-startup-click]';
const clicks = new WeakMap<HTMLElement, number>();

/** 仅在框架启动的空隙记录原控件，阻止复选框自行勾选后与应用状态不一致。 */
function capture(event: MouseEvent): void {
  if (!event.isTrusted || event.defaultPrevented || !(event.target instanceof Element)) return;
  const control = event.target.closest<HTMLElement>(selector);
  if (!control || control.matches(':disabled')) return;
  event.preventDefault();
  event.stopPropagation();
  clicks.set(control, (clicks.get(control) ?? 0) + 1);
}

/** 启动时先于 React 的事件代理处理点击。 */
export function captureStartupClicks(): void {
  window.addEventListener('click', capture, true);
}

/** 根布局已接管事件后，新点击交还 React，不常驻监听。 */
export function finishStartup(): void {
  window.removeEventListener('click', capture, true);
}

/** 流式区块可能晚于外壳水合。等原控件的 ref 就绪后再执行，替换或卸载的节点不会收到点击。 */
function activate(control: HTMLElement | null): void {
  if (!control) return;
  const count = clicks.get(control);
  if (!count) return;
  clicks.delete(control);
  queueMicrotask(() => {
    for (let i = 0; i < count && control.isConnected && control.matches(selector); i++) {
      control.click();
    }
  });
}

/** 只用于纯界面操作，原生 click 会自行忽略已禁用的控件。 */
export const startupControl = { 'data-startup-click': true, ref: activate };

/** 弹层触发按钮还需要保留自身引用，用于定位及关闭后恢复焦点。 */
export function startupTrigger(reference: RefObject<HTMLButtonElement | null>): {
  'data-startup-click': true;
  ref: (button: HTMLButtonElement | null) => void;
} {
  return {
    'data-startup-click': true,
    ref(button) {
      reference.current = button;
      activate(button);
    },
  };
}
