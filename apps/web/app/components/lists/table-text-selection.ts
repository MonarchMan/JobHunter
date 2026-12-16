/** 表格文字的起选范围向四周各扩展 6px，仍限制在单元格内。 */
const textSelectionInset = 6;

interface TextHit {
  readonly node: Text;
  readonly rect: DOMRect;
  readonly distance: number;
}

/** 区分文字、文字旁的留白和单元格其余区域。 */
export function tableTextHit(cell: Element, x: number, y: number): TextHit | null {
  const document = cell.ownerDocument;
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let nearest: TextHit | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (
      !(node instanceof Text) ||
      !node.data.trim() ||
      node.parentElement?.closest(
        '.sr-only, [hidden], [popover], button:not([data-record-details]), [contenteditable]',
      )
    )
      continue;

    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      if (rect.width <= 0 || rect.height <= 0) continue;
      const dx = Math.max(rect.left - x, x - rect.right, 0);
      const dy = Math.max(rect.top - y, y - rect.bottom, 0);
      const distance = Math.max(dx, dy);
      if (distance === 0) return { node, rect, distance };
      if (distance <= textSelectionInset && (!nearest || distance < nearest.distance)) {
        nearest = { node, rect, distance };
      }
    }
  }
  return nearest;
}

interface TextPosition {
  readonly node: Node;
  readonly offset: number;
}

/** 使用浏览器自身的字符命中结果，适配多行、中英文和双向文本。 */
function textPosition(document: Document, x: number, y: number): TextPosition | null {
  const caretDocument: {
    caretPositionFromPoint?: (x: number, y: number) => CaretPosition | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  } = document;
  const caret = caretDocument.caretPositionFromPoint?.(x, y);
  if (caret) return { node: caret.offsetNode, offset: caret.offset };
  const range = caretDocument.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}

/** 图标按钮、排序箭头和表单控件保留自己的指针行为。 */
function isTableControl(element: Element): boolean {
  const link = element.closest('a');
  return (
    element.closest('button:not([data-record-details]), input, select, textarea, [popover]') !==
      null ||
    (link !== null && !link.textContent.trim())
  );
}

/** 用同一个委托监听器覆盖公共表格、原生表格和详情内的表格。 */
export function observeTableTextSelection(document: Document): () => void {
  let activeCell: Element | null = null;
  let frame = 0;
  let point: { x: number; y: number } | null = null;
  let drag: { anchor: TextPosition; x: number; y: number; started: boolean } | null = null;

  function setCursor(cell: Element | null): void {
    if (activeCell === cell) return;
    activeCell?.removeAttribute('data-table-text-cursor');
    activeCell = cell;
    activeCell?.setAttribute('data-table-text-cursor', '');
  }

  function updateCursor(): void {
    frame = 0;
    const element = point && document.elementFromPoint(point.x, point.y);
    const cell = element && !isTableControl(element) ? element.closest('td, th') : null;
    setCursor(cell && point && tableTextHit(cell, point.x, point.y) ? cell : null);
  }

  function track(event: PointerEvent): void {
    if (event.pointerType !== 'mouse') return;
    if (!drag && !(event.target instanceof Element && event.target.closest('td, th'))) {
      if (activeCell || frame) stop();
      return;
    }
    point = { x: event.clientX, y: event.clientY };
    if (drag && event.buttons === 1) {
      if (!drag.started && Math.hypot(point.x - drag.x, point.y - drag.y) < 3) return;
      drag.started = true;
      const focus = textPosition(document, point.x, point.y);
      if (focus && drag.anchor.node.isConnected) {
        document
          .getSelection()
          ?.setBaseAndExtent(drag.anchor.node, drag.anchor.offset, focus.node, focus.offset);
      }
      return;
    }
    if (event.buttons === 0 && !frame) frame = requestAnimationFrame(updateCursor);
  }

  function start(event: PointerEvent): void {
    if (
      event.pointerType !== 'mouse' ||
      event.button !== 0 ||
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    const { target, clientX: x, clientY: y } = event;
    if (!(target instanceof Element) || isTableControl(target)) return;
    const cell = target.closest('td, th');
    const hit = cell && tableTextHit(cell, x, y);
    if (!hit?.distance) return;

    // 从文字旁起拖时，以邻近文字边缘作为锚点。字面上的拖选继续交给浏览器。
    const { rect } = hit;
    const anchor = textPosition(
      document,
      Math.min(Math.max(x, rect.left + 0.5), rect.right - 0.5),
      Math.min(Math.max(y, rect.top + 0.5), rect.bottom - 0.5),
    );
    if (anchor?.node !== hit.node) return;
    event.preventDefault();
    document.getSelection()?.removeAllRanges();
    drag = { anchor, x, y, started: false };
    setCursor(cell);
  }

  function stop(): void {
    drag = null;
    point = null;
    cancelAnimationFrame(frame);
    frame = 0;
    setCursor(null);
  }

  function end(event: PointerEvent): void {
    drag = null;
    track(event);
  }

  document.addEventListener('pointermove', track, true);
  document.addEventListener('pointerdown', start, true);
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', stop, true);
  document.documentElement.addEventListener('pointerleave', stop);
  window.addEventListener('blur', stop);
  return () => {
    document.removeEventListener('pointermove', track, true);
    document.removeEventListener('pointerdown', start, true);
    document.removeEventListener('pointerup', end, true);
    document.removeEventListener('pointercancel', stop, true);
    document.documentElement.removeEventListener('pointerleave', stop);
    window.removeEventListener('blur', stop);
    stop();
  };
}
