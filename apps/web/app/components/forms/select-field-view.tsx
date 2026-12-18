import type { ReactElement } from 'react';
import { PluginMediaImage } from '../plugin-media.js';
import type { SelectFieldOption } from './select-field-types.js';
import styles from './select-field.module.css';

/** 父子标签的展示和测量使用同一分隔方式。 */
const childLabel = (parent: string, child: string): string => `${parent} / ${child}`;

/** 不依赖弹层挂载，直接从当前值取得可见标签。 */
export function selectLabel(options: readonly SelectFieldOption[], value: string): string {
  for (const option of options) {
    const child = option.children?.find((candidate) => candidate.value === value);
    if (child) return childLabel(option.label, child.label);
  }
  return options.find((option) => option.value === value)?.label ?? value;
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
  label,
  className,
}: {
  readonly options: readonly SelectFieldOption[];
  readonly label: string;
  readonly className?: string | undefined;
}): ReactElement {
  // 按有无图标各测量一次，测量文字不进入按钮的文本内容。
  const labels: string[] = [];
  const icons: string[] = [];
  let nested = false;
  for (const option of options) {
    (option.iconSrc ? icons : labels).push(option.label);
    if (option.children) {
      nested = true;
      for (const child of option.children) labels.push(childLabel(option.label, child.label));
    }
  }
  if (nested) labels.push(`返回${label}`);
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
