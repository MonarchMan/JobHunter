import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember } from './catalog.js';

/** 固德威的官方招聘来源执行入口。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember);
