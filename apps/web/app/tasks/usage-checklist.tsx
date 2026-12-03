'use client';
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Icon } from '../components/ui-icon.js';
import styles from './usage.module.css';
import tipStyles from '../components/button-tooltip.module.css';

/** 允许连续勾选；外部点击、焦点移出或 Escape 收起，Escape 将焦点还给按钮。 */
export function UsageChecklist({
  label,
  summary,
  children,
}: {
  label: string;
  summary?: string;
  children: ReactNode;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent): void => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
    };
  }, [open]);
  return (
    <div
      ref={root}
      className={styles.checklist}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        type="button"
        ref={trigger}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        className={
          summary ? styles.choiceTrigger : ['button-secondary', styles.iconTrigger].join(' ')
        }
        onClick={() => {
          setOpen(!open);
        }}
      >
        {summary ? (
          <>
            {summary}
            <Icon name="chevronDown" size={15} />
          </>
        ) : (
          <>
            <Icon name="columns" size={18} />
            {!open && (
              <span className={tipStyles.tooltip} role="tooltip">
                {label}
              </span>
            )}
          </>
        )}
      </button>
      {open && (
        <div className={styles.checkMenu} id={id} role="group" aria-label={label}>
          {children}
        </div>
      )}
    </div>
  );
}
