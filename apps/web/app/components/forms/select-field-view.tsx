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
}: {
  readonly options: readonly SelectFieldOption[];
  readonly label: string;
}): ReactElement {
  return (
    <span className={styles.optionSizer} aria-hidden="true">
      {options.map((option) => (
        <span className={styles.optionMeasure} key={option.value}>
          <span className={option.iconSrc ? styles.optionLabel : undefined}>
            {option.iconSrc ? <span className={styles.optionIconSizer} /> : null}
            {option.label}
          </span>
          {option.children?.map((child) => (
            <span key={child.value}>{childLabel(option.label, child.label)}</span>
          ))}
        </span>
      ))}
      {options.some((option) => option.children) ? <span>返回{label}</span> : null}
    </span>
  );
}
