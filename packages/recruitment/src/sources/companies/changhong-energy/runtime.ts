import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember } from './catalog.js';

/** 仅注册集团招聘系统内已核实的新能源子树。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember);
