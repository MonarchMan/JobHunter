'use client';

import { useOptimistic, useTransition, type ComponentProps, type ReactElement } from 'react';
import { SelectField } from './select-field.js';

/** 选择立即可见，导航完成或中断后以路由值为准。 */
export function RouteSelectField({
  value,
  onValueChange,
  disabled = false,
  ...props
}: ComponentProps<typeof SelectField> & {
  value: string;
  onValueChange: (value: string) => void;
}): ReactElement {
  const [selection, setSelection] = useOptimistic(value);
  const [pending, startTransition] = useTransition();
  return (
    <SelectField
      {...props}
      value={selection}
      disabled={disabled || pending}
      onValueChange={(next) => {
        startTransition(() => {
          setSelection(next);
          onValueChange(next);
        });
      }}
    />
  );
}
