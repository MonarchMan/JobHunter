import type { IndustryDirections } from '../direction-contract.js';

/** 智能制造专业方向。 */
export const smartManufacturingDirections = {
  key: 'smart-manufacturing',
  jobDirections: [
    { family: '研发', name: '机器人控制', aliases: ['运动控制', '机器人运动规划与控制'] },
    // 限定结构岗位职称，避免把结构件采购或组织结构设计识别成机械研发。
    {
      family: '研发',
      name: '机械设计',
      aliases: ['机械研发', '结构工程师', '结构高级工程师', '结构设计工程师'],
    },
    { family: '研发', name: '热设计' },
    { family: '研发', name: '电气设计' },
    { family: '设备', name: '自动化设备' },
    { family: '工艺', name: '装配工艺' },
    { family: '测试', name: '可靠性测试' },
  ],
} as const satisfies IndustryDirections;
