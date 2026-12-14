/** 默认表格遮罩显示期间跟踪可见数据区；返回清理函数，不修改表格尺寸和滚动位置。 */
export function trackTableLoadingPosition(surface: HTMLElement): () => void {
  const target = surface.querySelector<HTMLElement>(
    ':scope > [data-table-scroll] > table > tbody, :scope > [data-table-empty]',
  );
  if (!target) return () => undefined;
  const ancestors: HTMLElement[] = [];
  for (
    let node = target.parentElement;
    node && node !== document.documentElement;
    node = node.parentElement
  ) {
    ancestors.push(node);
  }
  const viewport = window.visualViewport;
  let frame = 0;

  // 1、按轴裁剪：横向滚动表格不能把表头、滚动条或屏幕外的列算进可见区域。
  function position(): void {
    frame = 0;
    if (!target) return;
    const box = target.getBoundingClientRect();
    const x = viewport?.offsetLeft ?? 0;
    const y = viewport?.offsetTop ?? 0;
    let left = Math.max(box.left, x);
    let right = Math.min(box.right, x + (viewport?.width ?? document.documentElement.clientWidth));
    let top = Math.max(box.top, y);
    let bottom = Math.min(
      box.bottom,
      y + (viewport?.height ?? document.documentElement.clientHeight),
    );
    for (const ancestor of ancestors) {
      const { overflowX, overflowY } = getComputedStyle(ancestor);
      if (overflowX === 'visible' && overflowY === 'visible') continue;
      const rect = ancestor.getBoundingClientRect();
      if (overflowX !== 'visible') {
        const start = rect.left + ancestor.clientLeft;
        left = Math.max(left, start);
        right = Math.min(right, start + ancestor.clientWidth);
      }
      if (overflowY !== 'visible') {
        const start = rect.top + ancestor.clientTop;
        top = Math.max(top, start);
        bottom = Math.min(bottom, start + ancestor.clientHeight);
      }
    }
    // 2、保留原有遮罩与旋转动画，只移动指示；不可见时不让它溢出到相邻内容上。
    const room = Math.min(right - left, bottom - top);
    surface.style.setProperty('--table-spinner-visibility', room >= 6 ? 'visible' : 'hidden');
    if (room < 6) return;
    surface.style.setProperty('--table-spinner-x', `${String((left + right) / 2 - box.left)}px`);
    surface.style.setProperty('--table-spinner-y', `${String((top + bottom) / 2 - box.top)}px`);
    surface.style.setProperty('--table-spinner-room', `${String(room)}px`);
  }

  // 3、嵌套容器的 scroll 不冒泡；捕获后按帧合并，只在遮罩实际存在时监听。
  function schedule(): void {
    if (!frame) frame = window.requestAnimationFrame(position);
  }
  position();
  const resize = new ResizeObserver(schedule);
  for (const element of [target, ...ancestors]) resize.observe(element);
  window.addEventListener('scroll', schedule, true);
  window.addEventListener('resize', schedule);
  viewport?.addEventListener('resize', schedule);
  viewport?.addEventListener('scroll', schedule);
  return () => {
    window.removeEventListener('scroll', schedule, true);
    window.removeEventListener('resize', schedule);
    viewport?.removeEventListener('resize', schedule);
    viewport?.removeEventListener('scroll', schedule);
    resize.disconnect();
    window.cancelAnimationFrame(frame);
    for (const suffix of ['visibility', 'x', 'y', 'room'])
      surface.style.removeProperty(`--table-spinner-${suffix}`);
  };
}
