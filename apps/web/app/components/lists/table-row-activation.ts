import type { MouseEvent } from 'react';
import { tableTextHit } from './table-text-selection.js';

/** 已有选区时，指针点击负责结束选择；键盘和程序化激活继续使用原生入口。 */
export function selectionClick(event: MouseEvent<HTMLElement>): boolean {
  return (
    event.detail > 0 && event.currentTarget.ownerDocument.getSelection()?.isCollapsed === false
  );
}

/** 可点击行的留白打开详情，文字及独立控件交给浏览器处理。 */
export function tableRowClick(event: MouseEvent<HTMLElement>): boolean {
  const { currentTarget, target, clientX, clientY } = event;
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    !(target instanceof Element) ||
    !currentTarget.contains(target) ||
    target.closest(
      'a, button, input, label, select, textarea, summary, dialog, [role="button"], [role="link"], [contenteditable], [data-row-navigation-ignore]',
    )
  )
    return false;

  const document = currentTarget.ownerDocument;
  if (document.getSelection()?.isCollapsed === false) return false;
  const cell = target.closest('td, th');
  return event.detail === 0 || !cell || !tableTextHit(cell, clientX, clientY);
}
