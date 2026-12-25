import { useId, type ReactElement } from 'react';
import { SwitchField } from '../components/forms/switch-field.js';
import styles from './workflow-settings.module.css';

/** 设置页共用的开关行。整行均可点击，影响说明与开关名称分别读出。 */
export function PreferenceToggle({
  title,
  description,
  checked,
  onChange,
  disabledReason,
  className,
}: Readonly<{
  title: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabledReason?: string | undefined;
  className?: string | undefined;
}>): ReactElement {
  const descriptionId = useId();
  return (
    <label className={[styles.toggleRow, className].filter(Boolean).join(' ')}>
      <span className={styles.rowCopy}>
        <strong>{title}</strong>
        {description && <small id={descriptionId}>{description}</small>}
      </span>
      <SwitchField
        label={title}
        describedBy={description ? descriptionId : undefined}
        checked={checked}
        disabledReason={disabledReason}
        onChange={onChange}
      />
    </label>
  );
}
