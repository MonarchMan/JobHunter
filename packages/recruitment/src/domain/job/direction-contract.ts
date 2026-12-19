/** 跨行业唯一的岗位大类。未知类别只用于保留无法判定的结果。 */
export const canonicalJobFamilies = [
  '研发',
  '产品',
  '设计',
  '运营',
  '销售',
  '职能',
  '市场',
  '数据',
  '测试',
  '工艺',
  '生产',
  '设备',
  '质量',
  '供应链',
  '其他',
] as const;

/** 可用于职位快照的统一一级分类，含未知类别。 */
export type CanonicalJobFamily = (typeof canonicalJobFamilies)[number];

/** 行业插件的纯岗位贡献。方向名称同时是可匹配的标准词，别名不作为额外选项。 */
export interface JobDirection {
  readonly family: Exclude<CanonicalJobFamily, '其他'>;
  readonly name: string;
  readonly aliases?: readonly string[];
}

/** 仅包含纯数据，供行业目录和不加载企业适配器的客户端复用。 */
export interface IndustryDirections {
  readonly key: string;
  readonly jobDirections?: readonly JobDirection[];
}
