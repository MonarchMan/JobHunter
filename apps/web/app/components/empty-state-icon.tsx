import type { ReactElement } from 'react';
import { Icon, type IconName } from './ui-icon.js';

/** 空状态统一使用装饰性 SVG；不渲染符号字符，避免触发系统字体回退。 */
export function EmptyStateIcon({ name }: Readonly<{ name: IconName }>): ReactElement {
  return (
    <span className="empty-state-icon" aria-hidden="true">
      <Icon name={name} size={26} />
    </span>
  );
}
