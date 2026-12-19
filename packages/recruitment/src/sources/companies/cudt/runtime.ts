import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册联通数科独立租户的公开分区。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
