import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 读取无端科技的北森官网职位。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
