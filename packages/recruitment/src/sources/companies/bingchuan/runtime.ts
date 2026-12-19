import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 读取冰川网络的北森官网职位。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
