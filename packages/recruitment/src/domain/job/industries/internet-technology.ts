import type { IndustryDirections } from '../direction-contract.js';

/** 互联网行业专用方向，算法等通用能力由公共目录提供。 */
export const internetTechnologyDirections = {
  key: 'internet-technology',
  jobDirections: [
    { family: '测试', name: '软件测试', aliases: ['测试开发', '自动化测试'] },
    { family: '研发', name: '游戏开发', aliases: ['游戏程序'] },
    { family: '运营', name: '内容运营' },
  ],
} as const satisfies IndustryDirections;
