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
        '芯片开发工程师',
        '芯片高速接口IP设计',
      ],
    },
    {
      family: '研发',
      name: '数字IC',
      aliases: ['数字电路设计', '数字IC设计', '数字后端设计', '数字IC后端', '车规数字设计'],
    },
    { family: '研发', name: '模拟IC', aliases: ['模拟电路设计', '模拟IC设计', '车规模拟设计'] },
    {
      family: '研发',
      name: '芯片验证',
      aliases: ['ic验证', '数字验证', 'DRAM设计验证', 'ASIC Verification'],
    },
    {
      family: '研发',
      name: '芯片版图设计',
      aliases: ['IC版图', '模拟版图', '版图设计工程师', 'ASIC TOP Floorplan'],
    },
    {
      family: '研发',
      name: 'GPU架构设计',
      aliases: ['GPU架构工程师', 'GPU计算架构', 'GPU体系结构科学家', 'GPU微架构', 'GPU Architect'],
    },
    {
      family: '研发',
      name: 'GPU驱动开发',
      aliases: ['GPU图形驱动开发', 'GPU计算驱动工程师', 'GPU驱动研发'],
    },
    {
      family: '研发',
      name: 'AI编译器',
      aliases: ['GPU编译器', '深度学习编译器', 'GPU Compiler', 'Deep Learning Compiler'],
    },
    { family: '研发', name: '算子优化', aliases: ['AI算子库', '算子性能优化', '算子库性能优化'] },
    {
      family: '研发',
      name: 'EDA软件开发',
      aliases: ['EDA软件研发', 'EDA开发工程师', 'EDA算法开发', '电路仿真算法', '物理验证软件开发'],
    },
    {
      family: '研发',
      name: '存储芯片设计',
      aliases: [
        'DRAM电路设计',
        'DRAM数字电路设计',
        '存储IP设计',
        '存储器电路设计',
        '存储器器件设计',
      ],
    },
    {
      family: '研发',
      name: '半导体设备研发',
      aliases: ['MOCVD设备研发', '薄膜设备研发', '刻蚀设备研发', 'PECVD设备研发', 'EPI设备研发'],
    },
    { family: '研发', name: '光学算法', aliases: ['光学仿真算法'] },
    {
      family: '研发',
      name: '半导体量测',
      aliases: ['晶圆量测', '光学量测算法', '晶圆缺陷检测算法'],
    },
    { family: '工艺', name: '光刻', aliases: ['光刻工艺'] },
    { family: '工艺', name: '刻蚀', aliases: ['刻蚀工艺'] },
    { family: '工艺', name: '薄膜工艺', aliases: ['薄膜沉积'] },
    { family: '设备', name: '半导体设备' },
    { family: '测试', name: '芯片测试', aliases: ['ic测试'] },
    { family: '测试', name: '可靠性测试' },
  ],
} as const satisfies IndustryDirections;
