import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 将本公司已声明的公开渠道绑定到北森分页适配器。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
