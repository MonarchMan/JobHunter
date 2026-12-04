'use client';

import * as SelectPrimitive from '@radix-ui/react-select';
import type { CSSProperties, ReactElement } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../ui-icon.js';
import { PluginMediaImage } from '../plugin-media.js';
import styles from './select-field.module.css';

const valuePrefix = 'jobhunter-select:';
const encode = (value: string): string => `${valuePrefix}${value}`;
const decode = (value: string): string => value.slice(valuePrefix.length);

/** 父子标签的显示和测量使用相同的分隔方式。 */
const childLabel = (parent: string, child: string): string => `${parent} / ${child}`;

/** 一级选项可带一层子选项；只有叶子选择会提交表单值。 */
export interface SelectFieldOption {
  readonly label: string;
  readonly value: string;
  readonly iconSrc?: string;
  readonly children?: readonly { readonly label: string; readonly value: string }[];
}

/** 触发框和菜单项共用展示内容，不依赖 Radix 挂载隐藏的列表来回填选中项。 */
function optionContent(option: SelectFieldOption): ReactElement | string {
  if (!option.iconSrc) return option.label;
  return (
    <span className={styles.optionLabel}>
      <PluginMediaImage src={option.iconSrc} alt="" width={22} height={22} />
      <span>{option.label}</span>
    </span>
  );
}

/** 统一单选与两级选择的外观及 Radix 键盘、弹层语义。 */
export function SelectField({
  name,
  label,
  options,
  defaultValue = '',
  value,
  onValueChange,
  disabled = false,
  compact = false,
}: Readonly<{
  name: string;
  label: string;
  options: readonly SelectFieldOption[];
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  compact?: boolean;
}>): ReactElement {
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const selectedValue = value ?? uncontrolledValue;
  const [branch, setBranch] = useState<SelectFieldOption | null>(null);
  const [open, setOpen] = useState(false);
  const [prepared, setPrepared] = useState(false);
  const [popupFont, setPopupFont] = useState<CSSProperties>({});
  const [portalContainer, setPortalContainer] = useState<HTMLElement | undefined>();
  const changingLevel = useRef(false);
  const openRef = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const cascading = options.some((option) => option.children);
  const selectedParent = options.find((option) =>
    option.children?.some((child) => child.value === selectedValue),
  );
  const selectedChild = selectedParent?.children?.find((child) => child.value === selectedValue);
  const selectedOption = options.find((option) => option.value === selectedValue);
  const selectedLabel =
    selectedParent && selectedChild
      ? childLabel(selectedParent.label, selectedChild.label)
      : (selectedOption?.label ?? selectedValue);
  const visibleOptions = branch?.children ?? options;

  useEffect(() => {
    setUncontrolledValue(defaultValue);
  }, [defaultValue]);

  return (
    <>
      <input type="hidden" name={name} value={selectedValue} />
      <SelectPrimitive.Root
        key={branch?.value ?? 'root'}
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
          // 1、父项选中后的自动关闭只属于旧层，不得关闭刚打开的子层。
          if (!nextOpen && changingLevel.current) {
            changingLevel.current = false;
            return;
          }
          // 2、重新打开从大类开始；关闭不换 Root，避免 Enter 尾事件再次打开触发框。
          openRef.current = nextOpen;
          setOpen(nextOpen);
          if (nextOpen) setBranch(null);
        }}
        value={cascading && !branch ? '' : encode(selectedValue)}
        onValueChange={(nextValue) => {
          // 1、返回或进入子层不提交值；重建 Root 让原语重新定位选项焦点。
          if (nextValue === 'back') {
            changingLevel.current = true;
            setBranch(null);
            return;
          }
          const decodedValue = decode(nextValue);
          const nextBranch = options.find((option) => option.value === decodedValue);
          if (!branch && nextBranch?.children) {
            changingLevel.current = true;
            setBranch(nextBranch);
            return;
          }
          // 2、只在叶子确认时一次性提交，随后关闭并恢复触发框。
          if (value === undefined) setUncontrolledValue(decodedValue);
          onValueChange?.(decodedValue);
        }}
      >
        <SelectPrimitive.Trigger
          ref={trigger}
          onFocus={() => {
            setPrepared(true);
          }}
          className={[styles.trigger, compact ? styles.compact : undefined]
            .filter(Boolean)
            .join(' ')}
          aria-label={label}
          title={selectedLabel}
          data-authored-select-trigger
        >
          <SelectPrimitive.Value placeholder={cascading ? selectedLabel : undefined}>
            {!cascading && selectedOption ? optionContent(selectedOption) : selectedLabel}
          </SelectPrimitive.Value>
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
            {cascading ? <span>返回{label}</span> : null}
          </span>
          <SelectPrimitive.Icon className={styles.icon}>
            <Icon name="chevronDown" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal container={portalContainer}>
          <SelectPrimitive.Content
            onCloseAutoFocus={(event) => {
              if (!cascading) return;
              // 1、切层期间旧弹层不得抢走新层焦点；真正关闭才回到当前触发框。
              event.preventDefault();
              if (!openRef.current) trigger.current?.focus();
            }}
            aria-label={branch ? `${label}：${branch.label}` : label}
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
              {branch && (
                <SelectPrimitive.Item className={styles.item} value="back">
                  <SelectPrimitive.ItemText>返回{label}</SelectPrimitive.ItemText>
                </SelectPrimitive.Item>
              )}
              {(open || prepared ? visibleOptions : []).map((option) => (
                <SelectPrimitive.Item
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
