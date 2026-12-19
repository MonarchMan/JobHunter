import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 从优必选各招聘栏目读取含职位正文的北森列表。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
