'use client';

import * as SelectPrimitive from '@radix-ui/react-select';
import type { CSSProperties, KeyboardEvent, ReactElement } from 'react';
import { useRef, useState } from 'react';
import { Icon } from '../ui-icon.js';
import type { SelectFieldProperties } from './select-field-types.js';
import { optionContent, selectLabel, SelectFieldSizer } from './select-field-view.js';
import styles from './select-field.module.css';

const valuePrefix = 'jobhunter-select:';
const encode = (value: string): string => `${valuePrefix}${value}`;
const decode = (value: string): string => value.slice(valuePrefix.length);

/** 相邻选项同步移焦，避免 Radix 延后移焦时紧随其后的 Enter 仍提交旧值。 */
function focusAdjacentOption(event: KeyboardEvent<HTMLDivElement>): void {
  if (event.defaultPrevented || event.nativeEvent.isComposing) return;
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const current = event.target;
  if (!(current instanceof HTMLElement) || current.getAttribute('role') !== 'option') return;
  const next =
    event.key === 'ArrowDown' ? current.nextElementSibling : current.previousElementSibling;
  // 边界、禁用项及其他按键继续沿用控件的默认导航。
  if (!(next instanceof HTMLElement) || !next.matches('[role="option"]:not([data-disabled])'))
    return;
  event.preventDefault();
  next.scrollIntoView({ block: 'nearest' });
  next.focus({ preventScroll: true });
}

/** 仅在首次打开后挂载的扁平单选，接续触发请求。 */
export function SelectFieldInteraction({
  label,
  options,
  value,
  onValueChange,
  disabled = false,
  compact = false,
  initialFont,
  initialContainer,
}: SelectFieldProperties & {
  readonly initialFont: CSSProperties;
  readonly initialContainer: HTMLElement | undefined;
}): ReactElement {
  const selectedValue = value ?? '';
  const [open, setOpen] = useState(true);
  const [popupFont, setPopupFont] = useState<CSSProperties>(initialFont);
  const [portalContainer, setPortalContainer] = useState<HTMLElement | undefined>(initialContainer);
  const trigger = useRef<HTMLButtonElement>(null);
  const selectedOption = options.find((option) => option.value === selectedValue);
  const selectedLabel = selectLabel(options, selectedValue);

  return (
    <>
      <SelectPrimitive.Root
        disabled={disabled}
        open={open}
        onOpenChange={(nextOpen) => {
          // 原生模态窗口之外的节点会被设为 inert，选项需挂在当前 dialog 内。
          if (nextOpen) {
            setPortalContainer(trigger.current?.closest('dialog') ?? undefined);
            // 弹层经 Portal 脱离表单，显式继承触发框的实际字体，避免回退到页面字号。
            if (trigger.current) {
              const font = getComputedStyle(trigger.current);
              setPopupFont({
                fontSize: font.fontSize,
                fontFamily: font.fontFamily,
                lineHeight: font.lineHeight,
                fontWeight: font.fontWeight,
              });
            }
          }
          setOpen(nextOpen);
        }}
        value={encode(selectedValue)}
        onValueChange={(nextValue) => {
          onValueChange?.(decode(nextValue));
        }}
      >
        <SelectPrimitive.Trigger
          ref={trigger}
          className={[styles.trigger, compact ? styles.compact : undefined]
            .filter(Boolean)
            .join(' ')}
          aria-label={label}
          title={selectedLabel}
          data-authored-select-trigger
        >
          <SelectPrimitive.Value>
            {selectedOption ? optionContent(selectedOption) : selectedLabel}
          </SelectPrimitive.Value>
          <SelectFieldSizer options={options} />
          <SelectPrimitive.Icon className={styles.icon}>
            <Icon name="chevronDown" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        {/* 首次打开后保留弹层子树，让 Radix 完成关闭和焦点恢复。 */}
        <SelectPrimitive.Portal container={portalContainer}>
          <SelectPrimitive.Content
            onKeyDown={focusAdjacentOption}
            aria-label={label}
            className={styles.content}
            style={popupFont}
            position="popper"
            side="bottom"
            sideOffset={6}
            align="start"
            collisionPadding={12}
            data-authored-select-content
          >
            <SelectPrimitive.ScrollUpButton className={styles.scrollButton}>
              <Icon name="chevronUp" />
            </SelectPrimitive.ScrollUpButton>
            <SelectPrimitive.Viewport className={styles.viewport}>
              {options.map((option, index) => (
                <SelectPrimitive.Item
                  // 每级滚动列表保留一个键盘入口，其余项继续使用方向键导航。
                  tabIndex={index === 0 ? 0 : -1}
                  className={styles.item}
                  key={encode(option.value)}
                  value={encode(option.value)}
                  title={option.label}
                >
                  <SelectPrimitive.ItemText>{optionContent(option)}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className={styles.indicator}>
                    <Icon name="check" />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
            <SelectPrimitive.ScrollDownButton className={styles.scrollButton}>
              <Icon name="chevronDown" />
            </SelectPrimitive.ScrollDownButton>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    </>
  );
}
