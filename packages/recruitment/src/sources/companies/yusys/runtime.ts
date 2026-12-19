import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册宇信科技的北森列表。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
