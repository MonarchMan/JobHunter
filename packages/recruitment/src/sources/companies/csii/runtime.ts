import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册科蓝软件的北森列表。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
