import type { IndustryDirections } from '../direction-contract.js';

/** 按协议实现、射频电路和光通信设计职责区分，不将数通产品名当作职责。 */
export const telecomDirections = {
  key: 'telecom',
  jobDirections: [
    {
      family: '研发',
      name: '通信协议开发',
      aliases: ['通信协议栈', '协议软件设计师', '物理层软件设计师'],
    },
    { family: '研发', name: '射频设计', aliases: ['射频工程师', '射频仿真'] },
    { family: '研发', name: '天线设计', aliases: ['天线工程师', '天线专家'] },
    { family: '研发', name: '硅光设计', aliases: ['硅光版图'] },
    { family: '测试', name: '硅光测试', aliases: ['硅光芯片测试'] },
  ],
} as const satisfies IndustryDirections;
