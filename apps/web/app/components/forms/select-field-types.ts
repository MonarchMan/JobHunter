/** 各层同级值唯一，叶子值在整棵树中唯一。仅叶子可提交表单值。 */
export interface SelectFieldOption {
  readonly label: string;
  readonly value: string;
  readonly iconSrc?: string;
  /** 选定后默认显示完整路径，频率等有自然短称的选项可单独指定。 */
  readonly displayLabel?: string;
  readonly children?: readonly SelectFieldOption[];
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
