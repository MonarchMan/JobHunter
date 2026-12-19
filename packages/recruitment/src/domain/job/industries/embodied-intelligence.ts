import type { IndustryDirections } from '../direction-contract.js';

/** 复用智能制造的控制方向，补充机器人感知、决策和交互的专业职责。 */
export const embodiedIntelligenceDirections = {
  key: 'embodied-intelligence',
  jobDirections: [
    { family: '研发', name: '机器人控制', aliases: ['全身运动控制', '具身控制'] },
    { family: '研发', name: '具身算法', aliases: ['具身智能算法', '具身大模型'] },
    { family: '研发', name: '机器人导航', aliases: ['具身导航', '导航算法', '机器人规控'] },
    { family: '研发', name: '遥操作', aliases: ['遥操作系统'] },
    { family: '研发', name: '机器人仿真', aliases: ['具身智能仿真'] },
  ],
} as const satisfies IndustryDirections;
