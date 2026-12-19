import { domesticLocationTerms } from '../domain/job/domestic-locations.js';

/** 应用层使用的类型约束。 */
export type JobRegionDecision = 'domestic' | 'non_domestic' | 'unknown';

const domesticTerms = [...domesticLocationTerms, '全国', '中国', '远程', '多地', '不限'] as const;
const foreignTerms = [
  '利雅得',
  '迪拜',
  '多哈',
  '新加坡',
  '东京',
  '首尔',
  '伦敦',
  '纽约',
  '硅谷',
  '海外',
  '美国',
  '英国',
  '日本',
  '韩国',
  '沙特',
  '卡塔尔',
];

/** 根据职位地点文本判断国内、非国内或未知区域。 */
export function classifyJobRegion(locations: readonly string[]): JobRegionDecision {
  const text = locations.join(' ').trim().toLocaleLowerCase();
  if (!text) return 'unknown';
  if (foreignTerms.some((term) => text.includes(term.toLocaleLowerCase()))) return 'non_domestic';
  if (domesticTerms.some((term) => text.includes(term))) return 'domestic';
  return 'unknown';
}
