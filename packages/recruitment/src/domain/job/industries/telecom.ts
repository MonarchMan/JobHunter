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
    { family: '研发', name: '射频设计', aliases: ['射频工程师', '射频仿真', '射频开发'] },
    { family: '研发', name: '天线设计', aliases: ['天线工程师', '天线专家'] },
    {
      family: '研发',
      name: '基带研发',
      aliases: ['基带开发', '基带工程师', '基带高级工程师', '基带实习生', '硬件工程师（基带方向）'],
    },
    {
      family: '研发',
      name: 'BSP开发',
      aliases: ['BSP软件工程师', 'BSP软件实习生', 'BSP驱动开发'],
    },
    { family: '研发', name: '核心网研发', aliases: ['核心网开发', '核心网协议开发'] },
    { family: '研发', name: '算力网络开发', aliases: ['算网开发', '算力网络研发'] },
    {
      family: '研发',
      name: '通信系统研发',
      aliases: ['无线通信系统工程师', '通信系统研究员'],
    },
    { family: '研发', name: '硅光设计', aliases: ['硅光版图', '硅光芯片设计'] },
    // 光模块也有转产、采购与质量岗，只在明确从事硬件或器件开发时识别研发方向。
    {
      family: '研发',
      name: '光模块研发',
      aliases: ['光模块设计', '光模块硬件工程师', '光模块或器件工程师', '光器件开发'],
    },
    { family: '研发', name: '光纤光缆研发', aliases: ['光纤光缆设计'] },
    // 星辰计划以实验室命名具体研究岗位。限定到对应项目，避免按一般部门名判断。
    {
      family: '研发',
      name: '光电互连研发',
      aliases: ['光电互连设计', '光互连研发', '星辰-光电互连实验室'],
    },
    {
      family: '研发',
      name: '智算网络研发',
      aliases: ['智算网络开发', '智算网络架构师', '星辰-智算和智算网络实验室'],
    },
    { family: '测试', name: '硅光测试', aliases: ['硅光芯片测试'] },
    { family: '测试', name: '光互连测试', aliases: ['光互联测试', '光模块测试'] },
    { family: '测试', name: '通信终端测试', aliases: ['终端测试工程师', '终端测试实习生'] },
    // 限定运营商网络，避免把神经网络优化、应用网络加速等研发职责归为网络运维。
    {
      family: '运营',
      name: '无线网络优化',
      aliases: ['无线网优化', '通信网络优化', '移动网络优化', '通信网优工程师'],
    },
    { family: '运营', name: '云网运维', aliases: ['云网运营工程师', '算力运维工程师'] },
  ],
} as const satisfies IndustryDirections;
