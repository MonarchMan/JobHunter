/** 顶层选单和触发框对齐，空间不足时向上展开。级联可按实际内容加宽。 */
export function positionPopup(
  trigger: HTMLButtonElement,
  popup: HTMLDivElement,
  minWidth = 0,
): void {
  const rect = trigger.getBoundingClientRect();
  if (rect.bottom <= 0 || rect.top >= window.innerHeight) {
    const layer = popup.closest<HTMLElement>('[popover]');
    if (layer?.matches(':popover-open')) layer.hidePopover();
    return;
  }
  const font = getComputedStyle(trigger);
  const gap = 6;
  const margin = 12;
  const below = window.innerHeight - rect.bottom - gap - margin;
  const above = rect.top - gap - margin;
  const useBelow = below >= Math.min(popup.scrollHeight || 288, 288) || below >= above;
  const width = Math.min(Math.max(rect.width, minWidth), window.innerWidth - 2 * margin);
  popup.style.width = `${String(width)}px`;
  popup.style.left = `${String(Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin)))}px`;
  popup.style.top = useBelow ? `${String(rect.bottom + gap)}px` : 'auto';
  popup.style.bottom = useBelow ? 'auto' : `${String(window.innerHeight - rect.top + gap)}px`;
  popup.style.maxHeight = `min(18rem, ${String(Math.max(0, useBelow ? below : above))}px)`;
  popup.style.fontSize = font.fontSize;
  popup.style.fontFamily = font.fontFamily;
  popup.style.fontWeight = font.fontWeight;
  popup.style.lineHeight = font.lineHeight;
}
