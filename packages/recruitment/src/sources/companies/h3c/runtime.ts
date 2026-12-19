import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 按新华三招聘门户的公开分类注册适配器。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
