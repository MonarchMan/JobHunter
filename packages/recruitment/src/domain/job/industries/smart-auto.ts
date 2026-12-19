import type { IndustryDirections } from '../direction-contract.js';

/** 智能汽车专业方向。 */
export const smartAutoDirections = {
  key: 'smart-auto',
  jobDirections: [
    { family: '研发', name: '自动驾驶', aliases: ['智能驾驶', '智驾'] },
    { family: '研发', name: '智能座舱' },
    { family: '研发', name: '车控软件', aliases: ['整车控制'] },
    // 感知、规划和定位适用于车辆及机器人，限定算法职责，避免将传感器产品名作为研发证据。
    { family: '研发', name: '感知算法', aliases: ['多模态感知模型', '智驾感知大模型'] },
    { family: '研发', name: '雷达算法', aliases: ['激光雷达感知算法', '毫米波雷达算法'] },
    {
      family: '研发',
      name: '决策规划',
      aliases: ['规控算法', '规控算法工程师', '路径规划算法', '决策与路径规划', '泊车规划算法'],
    },
    {
      family: '研发',
      name: '定位建图',
      aliases: ['SLAM算法', '地图定位算法', '视觉SLAM', '定位建图方向'],
    },
    { family: '研发', name: '智驾仿真', aliases: ['自动驾驶仿真', '辅助驾驶仿真'] },
    { family: '研发', name: '底盘控制', aliases: ['底盘电控系统', '底盘域软件开发'] },
    { family: '研发', name: '功能安全', aliases: ['预期功能安全'] },
    { family: '工艺', name: '冲压工艺' },
    { family: '工艺', name: '焊装工艺' },
    { family: '工艺', name: '涂装工艺' },
    { family: '测试', name: '整车测试' },
    { family: '测试', name: '道路测试', aliases: ['路测'] },
    {
      family: '测试',
      name: '硬件在环测试',
      aliases: ['HIL测试', 'HIL仿真测试', '台架测试工程师（HIL）'],
    },
  ],
} as const satisfies IndustryDirections;
