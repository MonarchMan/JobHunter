import type { IndustryDirections } from '../direction-contract.js';

/** 芯片设计和验证与量产测试分别归类。 */
export const semiconductorDirections = {
  key: 'semiconductor',
  jobDirections: [
    {
      family: '研发',
      name: '芯片设计',
      aliases: [
        '集成电路设计',
        'ic设计',
        '芯片架构设计',
        '芯片与器件设计',
        '芯片DFT设计',
        '芯片封装设计',
        '射频芯片设计',
      ],
    },
    { family: '研发', name: '数字IC', aliases: ['数字电路设计', '数字IC设计'] },
    { family: '研发', name: '模拟IC', aliases: ['模拟电路设计', '模拟IC设计'] },
    { family: '研发', name: '芯片验证', aliases: ['ic验证', '数字验证'] },
    {
      family: '研发',
      name: '半导体设备研发',
      aliases: ['MOCVD设备研发', '薄膜设备研发', '刻蚀设备研发', 'PECVD设备研发', 'EPI设备研发'],
    },
    { family: '工艺', name: '光刻', aliases: ['光刻工艺'] },
    { family: '工艺', name: '刻蚀', aliases: ['刻蚀工艺'] },
    { family: '工艺', name: '薄膜工艺', aliases: ['薄膜沉积'] },
    { family: '设备', name: '半导体设备' },
    { family: '测试', name: '芯片测试', aliases: ['ic测试'] },
    { family: '测试', name: '可靠性测试' },
  ],
} as const satisfies IndustryDirections;
