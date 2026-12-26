import { embodiedIntelligenceDirections } from '../../../domain/job/industries/embodied-intelligence.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as unitree } from '../../companies/unitree/catalog.js';
import { companySourceMember as agibot } from '../../companies/agibot/catalog.js';
import { companySourceMember as ubtech } from '../../companies/ubtech/catalog.js';
import { companySourceMember as robotera } from '../../companies/robotera/catalog.js';
import { companySourceMember as spiritai } from '../../companies/spiritai/catalog.js';
import { companySourceMember as ai2robotics } from '../../companies/ai2robotics/catalog.js';
import { companySourceMember as x2robot } from '../../companies/x2robot/catalog.js';
import { companySourceMember as xyzrobotics } from '../../companies/xyzrobotics/catalog.js';
import { companySourceMember as engineai } from '../../companies/engineai/catalog.js';
import { companySourceMember as tarsrobot } from '../../companies/tarsrobot/catalog.js';
import { companySourceMember as dynarobotics } from '../../companies/dynarobotics/catalog.js';
import { companySourceMember as gigaai } from '../../companies/gigaai/catalog.js';
import { companySourceMember as galbot } from '../../companies/galbot/catalog.js';
import { companySourceMember as fourier } from '../../companies/fourier/catalog.js';
import { companySourceMember as deeprobotics } from '../../companies/deeprobotics/catalog.js';

/** 具身智能与智能制造共享宇树科技的全部渠道。 */
export const embodiedIntelligenceIndustryPackage: IndustrySourcePackage = {
  ...embodiedIntelligenceDirections,
  industry: '具身智能',
  version: '0.1.0',
  enabledByDefault: false,
  extension: {
    media: {
      'industry.embodied-intelligence': 'robot.svg',
      'company.agibot': 'agibot.png',
      'company.ubtech': 'ubtech.png',
      'company.robotera': 'robotera.png',
      'company.spiritai': 'spiritai.png',
      'company.ai2robotics': 'ai2robotics.png',
      'company.x2robot': 'x2robot.png',
      'company.xyzrobotics': 'xyzrobotics.ico',
      'company.engineai': 'engineai.ico',
      'company.tarsrobot': 'tarsrobot.svg',
      'company.dynarobotics': 'dynarobotics.svg',
      'company.gigaai': 'gigaai.png',
      'company.galbot': 'galbot.png',
      'company.fourier': 'fourier.svg',
      'company.deeprobotics': 'deeprobotics.ico',
    },
    description:
      '具身智能研究智能系统如何借助身体感知环境、采取行动，并根据行动结果调整下一步。四足机器人走上碎石坡时，摄像头能帮它判断在哪里落脚。脚踩下去后，石块可能松动，它还得根据关节受力和机身姿态调整重心，才能继续前进。\n\n' +
      '机器人的身体结构也影响它能学会哪些动作。轮式底盘、机械臂和灵巧手各有不同的活动范围和受力限制。研发团队需要把机械设计、传感器、控制软件和学习算法结合起来，在仿真环境里反复试验，再用真实设备检验动作是否可靠。\n\n' +
      '具身智能插件收录了宇树科技、智元机器人、银河通用机器人等企业的招聘官网。以机器人到货架前取货为例，可以沿着它完成任务的步骤，找到与自己项目经验相关的岗位。\n\n' +
      '## 机器人完成一次抓取需要哪些技术\n\n' +
      '- 机器人导航解决如何到达货架的问题。做过定位建图、路径规划或动态避障，可以从这类职位看起。\n' +
      '- 具身算法决定抓什么、从哪里下手。相关岗位可能需要处理视觉和语言输入，或利用人类示范数据训练操作策略。\n' +
      '- 机器人控制负责让机械臂和手指按计划运动，并根据传感器反馈调整力度。可以留意轨迹跟踪、力控和全身运动控制。\n\n' +
      '## 从仿真项目找起\n\n' +
      '在「来源」中同步目标公司后，到「官网职位」选择「机器人仿真」。打开详情，看看团队是要搭建虚拟场景、评测操作策略，还是要将策略部署到真机上。\n\n' +
      '如果你曾用手柄或动作捕捉设备控制机械臂，也可以查看「遥操作」方向的岗位。',
  },
  companies: [
    unitree,
    agibot,
    ubtech,
    robotera,
    spiritai,
    ai2robotics,
    x2robot,
    xyzrobotics,
    engineai,
    tarsrobot,
    dynarobotics,
    gigaai,
    galbot,
    fourier,
    deeprobotics,
  ],
};
