'use client';

import type { ReactElement } from 'react';
import { SelectField } from '../components/forms/select-field.js';

/** 按周时提交具体星期，周日与调度器约定一致为 0。 */
export interface SyncFrequency {
  readonly frequency: 'daily' | 'weekly';
  readonly weekday: number;
}

const weekdays = ['一', '二', '三', '四', '五', '六', '日'].map((day, index) => ({
  value: String((index + 1) % 7),
  label: `周${day}`,
  displayLabel: `每周${day}`,
}));
const frequencies = [
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周', children: weekdays },
];

/** 邮箱摘要与选择框使用相同的短名称。 */
export function syncFrequencyLabel(frequency: SyncFrequency['frequency'], weekday = 1): string {
  if (frequency === 'daily') return '每天';
  return weekdays.find((day) => day.value === String(weekday))?.displayLabel ?? '每周一';
}

/** 工作流和邮箱共用频率选择，展开每周只导航，选定星期才改变计划。 */
export function SyncFrequencyField({
  name,
  value,
  disabled = false,
  onChange,
}: Readonly<{
  name: string;
  value: SyncFrequency;
  disabled?: boolean;
  onChange: (next: SyncFrequency) => void;
}>): ReactElement {
  return (
    <SelectField
      compact
      name={name}
      label="同步频率"
      options={frequencies}
      disabled={disabled}
      value={value.frequency === 'daily' ? 'daily' : String(value.weekday)}
      onValueChange={(next) => {
        if (next === 'daily') onChange({ frequency: 'daily', weekday: value.weekday });
        else onChange({ frequency: 'weekly', weekday: Number(next) });
      }}
    />
  );
}
