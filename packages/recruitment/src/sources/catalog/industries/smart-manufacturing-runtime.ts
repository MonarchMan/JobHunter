import type { IndustrySourceRuntime } from '../runtime.js';
import { smartManufacturingIndustryPackage } from './smart-manufacturing.js';
import { companySourceRuntime as dji } from '../../companies/dji/runtime.js';
import { companySourceRuntime as inovance } from '../../companies/inovance/runtime.js';
import { companySourceRuntime as hikrobot } from '../../companies/hikrobot/runtime.js';
import { companySourceRuntime as estun } from '../../companies/estun/runtime.js';
import { companySourceRuntime as lead } from '../../companies/lead/runtime.js';
import { companySourceRuntime as unitree } from '../../companies/unitree/runtime.js';

/** 智能制造运行时与纯目录共用成员顺序。 */
export const smartManufacturingRuntime: IndustrySourceRuntime = {
  manifest: smartManufacturingIndustryPackage,
  companies: [dji, inovance, hikrobot, estun, lead, unitree],
};
