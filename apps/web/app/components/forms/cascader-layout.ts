import { positionPopup } from './select-popup.js';

const gap = 4;
const margin = 12;

/** 窄屏逐级进入；未筛选时先让用户选一级，避免先返回才能更换类别。 */
export function isNarrowCascader(): boolean {
  return window.innerWidth < 560;
}

/** 仅滚动选项所在的列表，避免重开时改变整页滚动位置。 */
export function revealOption(panel: HTMLElement, option: HTMLElement): void {
  const top = option.offsetTop - panel.scrollTop;
  const bottom = top + option.offsetHeight;
  if (top < 0) panel.scrollTop += top;
  else if (bottom > panel.clientHeight) panel.scrollTop += bottom - panel.clientHeight;
}

/** 子面板与父项顶部对齐，同一条展开路径不折返覆盖之前的面板。 */
export function positionCascader(
  trigger: HTMLButtonElement,
  layer: HTMLDivElement,
  restorePath: boolean,
): void {
  const panels = Array.from(layer.querySelectorAll<HTMLDivElement>('[role="listbox"]'));
  const first = panels[0];
  const last = panels.at(-1);
  if (!first || !last) return;
  // 选择框内并列的各列共享外框与可用高度。每列至少能放下中文标签及状态图标。
  if (layer.hasAttribute('data-columns')) {
    const single = isNarrowCascader() || trigger.offsetWidth < 144 * Math.max(2, panels.length);
    layer.toggleAttribute('data-single', single);
    for (const panel of panels) panel.hidden = single && panel !== last;
    positionPopup(trigger, layer);
    if (restorePath && !single) {
      for (const panel of panels) {
        const anchor = panel.querySelector<HTMLElement>('[data-branch]');
        if (anchor) revealOption(panel, anchor);
      }
    }
    return;
  }
  const font = getComputedStyle(trigger);
  layer.style.fontSize = font.fontSize;
  layer.style.fontFamily = font.fontFamily;
  layer.style.fontWeight = font.fontWeight;
  layer.style.lineHeight = font.lineHeight;
  // 1、独立测量各层，不把上次单面板的定宽带到宽屏。
  delete layer.dataset.single;
  for (const panel of panels) {
    panel.hidden = false;
    panel.style.width = 'max-content';
    panel.style.maxHeight = '';
    panel.style.bottom = 'auto';
  }
  positionPopup(trigger, first, Math.ceil(first.getBoundingClientRect().width));
  let single = isNarrowCascader();
  let side: 'right' | 'left' | undefined;
  // 2、优先向右，也可向左。放不下时整条路径转为逐级切换。
  for (let index = 1; !single && index < panels.length; index++) {
    const parent = panels[index - 1];
    const child = panels[index];
    const anchor = parent?.querySelector<HTMLElement>('[data-branch]');
    if (!parent || !child || !anchor) break;
    if (restorePath) revealOption(parent, anchor);
    const box = parent.getBoundingClientRect();
    const width = child.getBoundingClientRect().width;
    side ??= box.right + gap + width <= window.innerWidth - margin ? 'right' : 'left';
    const left = side === 'right' ? box.right + gap : box.left - gap - width;
    if (left < margin || left + width > window.innerWidth - margin) {
      single = true;
      break;
    }
    const top = Math.min(anchor.getBoundingClientRect().top, box.bottom - anchor.offsetHeight);
    child.style.left = `${String(left)}px`;
    child.style.top = `${String(Math.max(margin, Math.min(top, window.innerHeight - margin - child.offsetHeight)))}px`;
  }
  // 3、窄屏保留当前级和返回入口，沿用触发框定位与可用高度。
  if (single) {
    layer.dataset.single = '';
    for (const panel of panels) panel.hidden = panel !== last;
    positionPopup(trigger, last, Math.ceil(last.getBoundingClientRect().width));
  }
}
