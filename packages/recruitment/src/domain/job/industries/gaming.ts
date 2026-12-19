import type { IndustryDirections } from '../direction-contract.js';

/** 区分游戏设计、研发和发行，沿用互联网行业的游戏开发方向。 */
export const gamingDirections = {
  key: 'gaming',
  jobDirections: [
    { family: '研发', name: '游戏开发', aliases: ['游戏程序员', '游戏引擎开发'] },
    {
      family: '产品',
      name: '游戏策划',
      aliases: ['系统策划', '数值策划', '关卡策划', '战斗策划', '玩法策划', '剧情策划'],
    },
    { family: '设计', name: '游戏美术', aliases: ['场景美术', '角色美术', '场景地编'] },
    { family: '设计', name: '游戏原画', aliases: ['场景原画', '角色原画'] },
    { family: '设计', name: '游戏动画', aliases: ['Spine动画', '3D动作设计'] },
    { family: '运营', name: '游戏发行', aliases: ['游戏海外发行', '发行运营'] },
    { family: '运营', name: '游戏运营', aliases: ['游戏本地化运营'] },
    { family: '测试', name: '游戏测试' },
  ],
} as const satisfies IndustryDirections;
