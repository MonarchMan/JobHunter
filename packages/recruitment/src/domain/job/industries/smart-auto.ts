import type { IndustryDirections } from '../direction-contract.js';

/** 智能汽车专业方向。 */
export const smartAutoDirections = {
  key: 'smart-auto',
  jobDirections: [
    { family: '研发', name: '自动驾驶', aliases: ['智能驾驶', '智驾'] },
    { family: '研发', name: '智能座舱' },
    { family: '研发', name: '车控软件', aliases: ['整车控制'] },
    { family: '工艺', name: '冲压工艺' },
    { family: '工艺', name: '焊装工艺' },
    { family: '工艺', name: '涂装工艺' },
    { family: '测试', name: '整车测试' },
    { family: '测试', name: '道路测试', aliases: ['路测'] },
  ],
} as const satisfies IndustryDirections;
