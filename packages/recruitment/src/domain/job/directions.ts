import {
  canonicalJobFamilies,
  type IndustryDirections,
  type JobDirection,
} from './direction-contract.js';
import { internetTechnologyDirections } from './industries/internet-technology.js';
import { smartAutoDirections } from './industries/smart-auto.js';
import { smartManufacturingDirections } from './industries/smart-manufacturing.js';
import { semiconductorDirections } from './industries/semiconductor.js';
import { newEnergyDirections } from './industries/new-energy.js';
import { artificialIntelligenceDirections } from './industries/artificial-intelligence.js';
import { embodiedIntelligenceDirections } from './industries/embodied-intelligence.js';
import { fintechDirections } from './industries/fintech.js';
import { telecomDirections } from './industries/telecom.js';
import { gamingDirections } from './industries/gaming.js';
import { bankingDirections } from './industries/banking.js';
import { quantSecuritiesDirections } from './industries/quant-securities.js';

export * from './direction-contract.js';

/** 首方行业顺序只在纯领域中定义，决定方向展示和同长度词项的匹配优先级。 */
export const firstPartyIndustryDirections = [
  internetTechnologyDirections,
  smartAutoDirections,
  smartManufacturingDirections,
  semiconductorDirections,
  newEnergyDirections,
  artificialIntelligenceDirections,
  embodiedIntelligenceDirections,
  fintechDirections,
  telecomDirections,
  gamingDirections,
  bankingDirections,
  quantSecuritiesDirections,
] as const satisfies readonly IndustryDirections[];

/** 来源清单按这个键集合逐项配对，新增或删除首方行业时静态检查覆盖范围。 */
export type FirstPartyIndustryKey = (typeof firstPartyIndustryDirections)[number]['key'];

const industryOrder = new Map<string, number>(
  firstPartyIndustryDirections.map(({ key }, index) => [key, index]),
);

/** 内置行业遵循目录顺序，其他行业随后按稳定键排序，避免依赖宿主的传入顺序和语言环境。 */
function compareIndustries(a: IndustryDirections, b: IndustryDirections): number {
  const left = industryOrder.get(a.key) ?? industryOrder.size;
  const right = industryOrder.get(b.key) ?? industryOrder.size;
  return left - right || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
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
  // 1、独立组合也要拒绝重复行业键，避免同名行业依赖输入先后合并别名。
  const keys = new Set<string>();
  for (const { key } of packages) {
    if (!key.trim() || key.trim() !== key || keys.has(key))
      throw new TypeError(`Duplicate or empty industry package key: ${key}`);
    keys.add(key);
  }
  // 2、按行业排好顺序后再合并，只使用传入的行业，保留每个行业内部的声明顺序。
  const directions = new Map<string, JobDirection>();
  const owners = new Map<string, string>();
  for (const item of [
    ...commonDirections,
    ...packages.toSorted(compareIndustries).flatMap((pack) => pack.jobDirections ?? []),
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
