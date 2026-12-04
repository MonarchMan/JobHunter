/** 一级选项可带一层子选项；只有叶子选择会提交表单值。 */
export interface SelectFieldOption {
  readonly label: string;
  readonly value: string;
  readonly iconSrc?: string;
  readonly children?: readonly { readonly label: string; readonly value: string }[];
}

/** 轻量展示与完整交互共用的单选契约；受控值优先于默认值。 */
export interface SelectFieldProperties {
  readonly name: string;
  readonly label: string;
  readonly options: readonly SelectFieldOption[];
  readonly defaultValue?: string;
  readonly value?: string;
  readonly onValueChange?: (value: string) => void;
  readonly disabled?: boolean;
  readonly compact?: boolean;
}
