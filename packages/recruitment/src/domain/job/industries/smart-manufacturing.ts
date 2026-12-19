import type { IndustryDirections } from '../direction-contract.js';

/** 智能制造专业方向。 */
export const smartManufacturingDirections = {
  key: 'smart-manufacturing',
  jobDirections: [
    {
      family: '研发',
      name: '机器人控制',
      aliases: ['运动控制', '机器人运动规划与控制', '机械臂运控算法'],
    },
    // 限定结构岗位职称，避免把结构件采购或组织结构设计识别成机械研发。
    {
      family: '研发',
      name: '机械设计',
      aliases: ['机械研发', '结构工程师', '结构高级工程师', '结构设计工程师'],
    },
    { family: '研发', name: '热设计' },
    { family: '研发', name: '电气设计' },
    { family: '研发', name: '电机控制', aliases: ['电机驱动设计'] },
    { family: '研发', name: '视觉算法', aliases: ['工业视觉算法', '机器视觉算法'] },
    // 工业软件业务包含售前和市场，只有明确的开发或架构职责才归入该方向。
    { family: '研发', name: '工业软件开发', aliases: ['工业软件架构师', '工业软件研发'] },
    // 工业控制产品也有售前、交付和项目管理岗，仅识别开发或设计职责。
    {
      family: '研发',
      name: '工业控制软件',
      aliases: ['PLC软件开发', '软件开发工程师（PLC）', 'DCS软件开发', '控制软件工程师'],
    },
    { family: '研发', name: '光学设计', aliases: ['光学工程师', '光学系统设计'] },
    { family: '研发', name: '液压设计', aliases: ['液压工程师', '液压系统设计'] },
    { family: '设备', name: '机器人调试', aliases: ['机械臂调试工程师'] },
    { family: '工艺', name: '增材制造工艺', aliases: ['3D打印工艺', '3D 打印工艺'] },
    { family: '设备', name: '自动化设备' },
    { family: '工艺', name: '装配工艺' },
    { family: '测试', name: '可靠性测试' },
  ],
} as const satisfies IndustryDirections;
