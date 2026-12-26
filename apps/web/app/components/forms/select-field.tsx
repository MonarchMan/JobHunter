'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { startupTrigger } from '../../../src/client/startup-clicks.js';
import { Icon } from '../ui-icon.js';
import { CascaderField } from './cascader-field.js';
import type { SelectFieldProperties } from './select-field-types.js';
import type * as SelectInteractionModule from './select-field-interaction.js';
import { optionContent, selectLabel, SelectFieldSizer } from './select-field-view.js';
import styles from './select-field.module.css';

export type { SelectFieldOption } from './select-field-types.js';

type Interaction = typeof SelectInteractionModule.SelectFieldInteraction;
let interactionModule: Promise<typeof SelectInteractionModule> | undefined;

/** 多个控件共享一次按需加载；失败不缓存，下一次操作可重试。 */
function loadInteraction(): Promise<typeof SelectInteractionModule> {
  interactionModule ??= import('./select-field-interaction.js').catch((error: unknown) => {
    interactionModule = undefined;
    throw error;
  });
  return interactionModule;
}

/** 预加载不挂载交互树，失败留给实际打开时显示并重试。 */
function prepareInteraction(): void {
  void loadInteraction().catch(() => undefined);
}

/** 调用方只提供选项树；扁平列表继续使用按需加载的单选控件。 */
export function SelectField(props: SelectFieldProperties): ReactElement {
  return props.options.some((option) => option.children?.length) ? (
    <CascaderField {...props} />
  ) : (
    <FlatSelectField {...props} />
  );
}

/** 未操作时只呈现标签、定宽和表单值；首次打开接续到按需加载的完整交互。 */
function FlatSelectField({
  defaultValue = '',
  value,
  onValueChange,
  disabled = false,
  compact = false,
  ...props
}: SelectFieldProperties): ReactElement {
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const [InteractionComponent, setInteraction] = useState<Interaction | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [initialFont, setInitialFont] = useState<CSSProperties>({});
  const [initialContainer, setInitialContainer] = useState<HTMLElement | undefined>();
  const trigger = useRef<HTMLButtonElement>(null);
  const request = useRef(0);
  const search = useRef({ text: '', at: 0 });
  const selectedValue = value ?? uncontrolledValue;
  const selectedLabel = selectLabel(props.options, selectedValue);
  const selectedOption = props.options.find((option) => option.value === selectedValue);

  useEffect(() => {
    setUncontrolledValue(defaultValue);
  }, [defaultValue]);

  /** 仅确认选择时修改值，交互模块切换不重置表单或发出业务回调。 */
  function select(nextValue: string): void {
    if (value === undefined) setUncontrolledValue(nextValue);
    onValueChange?.(nextValue);
  }

  /** 取消尚未完成的打开请求；已离开的用户不会被延迟到达的模块抢回焦点。 */
  function cancelOpen(): void {
    request.current++;
    setBusy(false);
  }

  /** 保存首次打开意图和模态上下文，加载完成后直接打开而不是要求第二次点击。 */
  function open(): void {
    const button = trigger.current;
    if (!button || disabled) return;
    button.focus();
    const current = ++request.current;
    const font = getComputedStyle(button);
    setInitialFont({
      fontSize: font.fontSize,
      fontFamily: font.fontFamily,
      fontWeight: font.fontWeight,
      lineHeight: font.lineHeight,
    });
    setInitialContainer(button.closest('dialog') ?? undefined);
    setFailed(false);
    setBusy(true);
    void loadInteraction().then(
      (module) => {
        if (request.current !== current || trigger.current !== button || button.disabled) return;
        setBusy(false);
        setInteraction(() => module.SelectFieldInteraction);
      },
      () => {
        if (request.current !== current || trigger.current !== button) return;
        setBusy(false);
        setFailed(true);
      },
    );
  }

  return (
    <>
      <input type="hidden" name={props.name} value={selectedValue} />
      {InteractionComponent ? (
        <InteractionComponent
          {...props}
          value={selectedValue}
          onValueChange={select}
          disabled={disabled}
          compact={compact}
          initialFont={initialFont}
          initialContainer={initialContainer}
        />
      ) : (
        <button
          {...startupTrigger(trigger)}
          type="button"
          role="combobox"
          aria-label={props.label}
          aria-haspopup="listbox"
          aria-expanded={false}
          aria-autocomplete="none"
          aria-busy={busy}
          title={selectedLabel}
          disabled={disabled}
          data-authored-select-trigger
          data-state="closed"
          className={[styles.trigger, compact ? styles.compact : undefined]
            .filter(Boolean)
            .join(' ')}
          onPointerEnter={prepareInteraction}
          onFocus={prepareInteraction}
          onBlur={cancelOpen}
          onClick={open}
          onKeyDown={(event) => {
            if (event.key === 'Escape' || event.key === 'Tab') {
              cancelOpen();
              if (event.key === 'Escape' && busy) {
                event.preventDefault();
                event.stopPropagation();
              }
              return;
            }
            if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
              event.preventDefault();
              open();
              return;
            }
            // 关闭态保留按文字寻找选项的键盘语义，无需先挂载 Radix。
            if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
              const now = Date.now();
              const text = (now - search.current.at < 1000 ? search.current.text : '') + event.key;
              search.current = { text, at: now };
              const needle = text === event.key.repeat(text.length) ? event.key : text;
              const options = props.options;
              const current = options.findIndex((option) => option.value === selectedValue);
              // 单字循环到下一项；连续输入前缀时允许继续匹配当前项。
              const start = Math.max(needle.length === 1 ? current + 1 : current, 0);
              const rotated = [...options.slice(start), ...options.slice(0, start)];
              const match = rotated.find((option) =>
                option.label.toLocaleLowerCase().startsWith(needle.toLocaleLowerCase()),
              );
              if (match && match.value !== selectedValue) select(match.value);
            }
          }}
        >
          <span>{selectedOption ? optionContent(selectedOption) : selectedLabel}</span>
          <SelectFieldSizer options={props.options} />
          <span className={styles.icon} aria-hidden="true">
            <Icon name="chevronDown" />
          </span>
        </button>
      )}
      {failed ? <span role="alert">下拉选项加载失败，请重试。</span> : null}
    </>
  );
}
