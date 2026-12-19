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
      '覆盖人形机器人、灵巧操作和自主移动。启用后可同步企业官网职位，对比具身算法、机器人控制、导航和仿真方向的岗位要求。',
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
