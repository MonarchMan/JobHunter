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

/** 跨行业共享的方向。 */
const commonDirections: readonly JobDirection[] = [
  { family: '研发', name: '后端', aliases: ['服务端', 'backend', 'server'] },
  { family: '研发', name: '前端', aliases: ['frontend', 'web前端'] },
  {
    family: '研发',
    name: '算法',
    aliases: [
      '人工智能',
      '机器学习',
      '强化学习',
      '多模态算法',
      '计算机视觉',
      '生成式推荐',
      '深度学习',
      '大模型',
      'nlp',
      '推荐系统',
      '智能体',
      'agent开发',
      'agent 开发',
      'ai agent',
    ],
  },
  { family: '研发', name: '客户端', aliases: ['移动端', 'ios', 'android'] },
  { family: '研发', name: '嵌入式' },
  { family: '测试', name: '测试' },
  { family: '数据', name: '数据分析', aliases: ['商业分析', 'bi'] },
  { family: '产品', name: '产品经理', aliases: ['产品策划'] },
  { family: '设计', name: '交互设计', aliases: ['用户体验设计', 'ux'] },
  { family: '设计', name: '视觉设计', aliases: ['视觉实习生', 'ui', '用户界面'] },
  { family: '生产', name: '生产管理' },
  { family: '生产', name: '生产计划' },
  { family: '质量', name: '质量管理', aliases: ['品质管理', 'qa'] },
  { family: '质量', name: '质量控制', aliases: ['品控', '质检', 'qc'] },
  { family: '设备', name: '设备维护', aliases: ['设备维修', '设备保养', '设备运维'] },
  { family: '供应链', name: '采购' },
  { family: '供应链', name: '物流' },
  { family: '供应链', name: '供应商管理' },
];

/** 同名方向允许多个行业补充别名。名称及别名全局只能指向一个方向。 */
export function composeJobDirections(
  packages: readonly IndustryDirections[],
): readonly JobDirection[] {
  const directions = new Map<string, JobDirection>();
  const owners = new Map<string, string>();
  for (const item of [
    ...commonDirections,
    ...packages.flatMap((pack) => pack.jobDirections ?? []),
  ]) {
    const previous = directions.get(item.name);
    if (
      !canonicalJobFamilies.some((family) => family !== '其他' && family === item.family) ||
      (previous && previous.family !== item.family)
    ) {
      throw new TypeError(`Invalid job direction family: ${item.name}`);
    }
    for (const term of [item.name, ...(item.aliases ?? [])]) {
      const key = term.trim().toLowerCase();
      const owner = owners.get(key);
      if (
        !key ||
        term !== term.trim() ||
        term.includes('/') ||
        (owner && owner !== item.name) ||
        canonicalJobFamilies.some(
          (family) => family === term && (item.family !== term || item.name !== term),
        )
      ) {
        throw new TypeError(`Invalid or conflicting job direction: ${term}`);
      }
      owners.set(key, item.name);
    }
    directions.set(item.name, {
      family: item.family,
      name: item.name,
      aliases: [...new Set([...(previous?.aliases ?? []), ...(item.aliases ?? [])])],
    });
  }
  return [...directions.values()];
}
