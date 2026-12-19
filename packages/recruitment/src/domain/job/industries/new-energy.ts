import type { IndustryDirections } from '../direction-contract.js';

/** 新能源研发、制造及测试方向。 */
export const newEnergyDirections = {
  key: 'new-energy',
  jobDirections: [
    { family: '研发', name: '电芯研发', aliases: ['电芯开发', '电芯设计'] },
    { family: '研发', name: '材料研发', aliases: ['材料研究', '材料开发'] },
    { family: '研发', name: '电化学' },
    { family: '工艺', name: '电芯工艺', aliases: ['电池工艺'] },
    { family: '工艺', name: '模组工艺', aliases: ['pack工艺'] },
    { family: '设备', name: '锂电设备' },
    { family: '测试', name: '电池测试', aliases: ['电芯测试'] },
    { family: '测试', name: '安全测试' },
  ],
} as const satisfies IndustryDirections;
