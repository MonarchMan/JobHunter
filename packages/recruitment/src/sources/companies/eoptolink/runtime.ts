import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 按新易盛门户的公开分类注册适配器。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
