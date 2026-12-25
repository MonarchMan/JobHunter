'use client';

import type { ReactElement } from 'react';
import styles from './switch-field.module.css';

/** 受控开关。提供禁用原因时保留键盘和触屏访问，只允许查看原因，不能切换。 */
export function SwitchField({
  label,
  describedBy,
  checked,
  disabled = false,
  disabledReason,
  busy = false,
  onChange,
}: Readonly<{
  label: string;
  describedBy?: string | undefined;
  checked: boolean;
  disabled?: boolean;
  disabledReason?: string | undefined;
  busy?: boolean;
  onChange: (value: boolean) => void;
}>): ReactElement {
  // 仅在需要展示禁用原因时保留交互焦点，其余禁用开关跳过键盘导航。
  const reason = disabledReason ?? (busy ? '正在更新，请稍候' : undefined);
  return (
    <button
      type="button"
      role="switch"
      className={styles.control}
      aria-label={label}
      aria-describedby={describedBy}
      aria-checked={checked}
      disabled={disabled && !reason}
      aria-disabled={reason ? true : undefined}
      aria-busy={busy || undefined}
      aria-description={reason}
      data-tooltip={reason}
      data-tooltip-on-tap={reason ? true : undefined}
      data-tooltip-align="end"
      onClick={() => {
        // 等待服务器确认时保留当前焦点，拒绝重复提交。
        if (!disabled && !reason) onChange(!checked);
      }}
    >
      {reason && <span data-tooltip-container />}
    </button>
  );
}
