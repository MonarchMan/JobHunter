import type { ReactElement } from 'react';
import type { WebSourceSettings } from '@jobhunter/recruitment/contracts/web';
import { SelectField } from '../components/forms/select-field.js';
import { TimePicker } from '../components/forms/time-picker.js';
import { parseSchedule, scheduleExpression, type ScheduleModel } from './schedule-model.js';
import { scheduleLabel } from './schedule-label.js';
import styles from './source-settings-drawer.module.css';

const frequencies = [
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' },
  { value: 'hours', label: '间隔执行' },
];
const weekdays = ['一', '二', '三', '四', '五', '六', '日'].map((day, index) => ({
  value: String((index + 1) % 7),
  label: `周${day}`,
}));
const periods = [1, 2, 3, 4, 6, 8, 12].map((value) => ({
  value: String(value),
  label: `${String(value)} 小时`,
}));
const minutes = Array.from({ length: 60 }, (_, value) => ({
  value: String(value),
  label: `${String(value)} 分`,
}));

/** 仅生成可无损表达的周期。复杂计划保留原值，直到用户明确选择另一种频率。 */
export function ChannelScheduleFields({
  plan,
  onChange,
}: Readonly<{
  plan: WebSourceSettings['defaultSchedule'];
  onChange: (value: WebSourceSettings['defaultSchedule']) => void;
}>): ReactElement {
  const model = parseSchedule(plan.cronExpression);
  function change(patch: Partial<ScheduleModel>): void {
    onChange({ ...plan, cronExpression: scheduleExpression({ ...model, ...patch }) });
  }
  return (
    <div className={styles.frequency}>
      <SelectField
        compact
        name="schedule-mode"
        label="同步频率"
        value={model.mode}
        options={
          model.mode === 'custom'
            ? [...frequencies, { value: 'custom', label: '保留原计划' }]
            : frequencies
        }
        onValueChange={(mode) => {
          if (mode === 'daily' || mode === 'weekly' || mode === 'hours') change({ mode });
        }}
      />
      {model.mode === 'weekly' && (
        <SelectField
          compact
          name="weekday"
          label="执行星期"
          value={String(model.weekdays[0])}
          options={weekdays}
          onValueChange={(value) => {
            change({ weekdays: [Number(value)] });
          }}
        />
      )}
      {(model.mode === 'weekly' || model.mode === 'daily') && (
        <TimePicker
          label="执行时间"
          value={model.time}
          onChange={(time) => {
            change({ time });
          }}
        />
      )}
      {model.mode === 'hours' && (
        <>
          <SelectField
            compact
            name="hours"
            label="间隔小时数"
            value={String(model.hours)}
            options={periods}
            onValueChange={(value) => {
              change({ hours: Number(value) });
            }}
          />
          <SelectField
            compact
            name="minute"
            label="执行分钟"
            value={String(model.minute)}
            options={minutes}
            onValueChange={(value) => {
              change({ minute: Number(value) });
            }}
          />
        </>
      )}
      {model.mode === 'custom' && <span>{scheduleLabel(model.original)}</span>}
    </div>
  );
}
