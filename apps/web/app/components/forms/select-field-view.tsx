import type { ReactElement } from 'react';
import { PluginMediaImage } from '../plugin-media.js';
import type { SelectFieldOption } from './select-field-types.js';
import styles from './select-field.module.css';

/** 按叶子值定位选中路径，层级浏览不会修改表单值。 */
export function selectedPath(
  options: readonly SelectFieldOption[],
  value: string,
): SelectFieldOption[] {
  for (const option of options) {
    if (option.children?.length) {
      const child = selectedPath(option.children, value);
      if (child.length) return [option, ...child];
    } else if (option.value === value) return [option];
  }
  return [];
}

/** 不依赖弹层挂载，直接从当前值取得可见标签。 */
export function selectLabel(options: readonly SelectFieldOption[], value: string): string {
  const path = selectedPath(options, value);
  if (!path.length) return value;
  return path.at(-1)?.displayLabel ?? path.map((option) => option.label).join(' / ');
}

/** 选中项和弹层选项共用图标、文字展示，不加载交互库。 */
export function optionContent(option: SelectFieldOption): ReactElement | string {
  if (!option.iconSrc) return option.label;
  return (
    <span className={styles.optionLabel}>
      <PluginMediaImage src={option.iconSrc} alt="" width={22} height={22} />
      <span>{option.label}</span>
    </span>
  );
}

/** 两种触发层共用独立定宽内容，交互实现接入前后保持相同尺寸。 */
export function SelectFieldSizer({
  options,
  className,
}: {
  readonly options: readonly SelectFieldOption[];
  readonly className?: string | undefined;
}): ReactElement {
  // 按有无图标各测量一次，测量文字不进入按钮的文本内容。
  const labels: string[] = [];
  const icons: string[] = [];
  /** 仅按触发框可能显示的文本定宽，返回按钮和子面板单独测量。 */
  function measure(items: readonly SelectFieldOption[], prefix: string): void {
    for (const item of items) {
      const path = prefix + item.label;
      if (item.children?.length) measure(item.children, path + ' / ');
      else (item.iconSrc && !prefix ? icons : labels).push(item.displayLabel ?? path);
    }
  }
  measure(options, '');
  return (
    <span className={[styles.optionSizer, className].filter(Boolean).join(' ')} aria-hidden="true">
      {labels.length > 0 && (
        <span className={styles.optionMeasure} data-labels={labels.join('\n')} />
      )}
      {icons.length > 0 && (
        <span className={styles.optionLabel}>
          <span className={styles.optionIconSizer} />
          <span className={styles.optionMeasure} data-labels={icons.join('\n')} />
        </span>
      )}
    </span>
  );
}
