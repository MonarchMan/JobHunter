import type { IndustrySourceRuntime } from '../runtime.js';
import { embodiedIntelligenceIndustryPackage } from './embodied-intelligence.js';
import { companySourceRuntime as unitree } from '../../companies/unitree/runtime.js';
import { companySourceRuntime as agibot } from '../../companies/agibot/runtime.js';
import { companySourceRuntime as ubtech } from '../../companies/ubtech/runtime.js';
import { companySourceRuntime as robotera } from '../../companies/robotera/runtime.js';
import { companySourceRuntime as spiritai } from '../../companies/spiritai/runtime.js';
import { companySourceRuntime as ai2robotics } from '../../companies/ai2robotics/runtime.js';
import { companySourceRuntime as x2robot } from '../../companies/x2robot/runtime.js';
import { companySourceRuntime as xyzrobotics } from '../../companies/xyzrobotics/runtime.js';
import { companySourceRuntime as engineai } from '../../companies/engineai/runtime.js';
import { companySourceRuntime as tarsrobot } from '../../companies/tarsrobot/runtime.js';
import { companySourceRuntime as dynarobotics } from '../../companies/dynarobotics/runtime.js';
import { companySourceRuntime as gigaai } from '../../companies/gigaai/runtime.js';
import { companySourceRuntime as galbot } from '../../companies/galbot/runtime.js';
import { companySourceRuntime as fourier } from '../../companies/fourier/runtime.js';
import { companySourceRuntime as deeprobotics } from '../../companies/deeprobotics/runtime.js';

/** 共享企业直接复用原始运行时，避免重复注册。 */
export const embodiedIntelligenceRuntime: IndustrySourceRuntime = {
  manifest: embodiedIntelligenceIndustryPackage,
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
