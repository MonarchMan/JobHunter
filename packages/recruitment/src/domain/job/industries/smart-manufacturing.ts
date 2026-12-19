import type { IndustryDirections } from '../direction-contract.js';

/** 智能制造专业方向。 */
export const smartManufacturingDirections = {
  key: 'smart-manufacturing',
  jobDirections: [
    { family: '研发', name: '机器人控制', aliases: ['运动控制'] },
    { family: '研发', name: '机械设计', aliases: ['机械研发'] },
    { family: '研发', name: '电气设计' },
    { family: '设备', name: '自动化设备' },
    { family: '工艺', name: '装配工艺' },
    { family: '测试', name: '可靠性测试' },
  ],
} as const satisfies IndustryDirections;
