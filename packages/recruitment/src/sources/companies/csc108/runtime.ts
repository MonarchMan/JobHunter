import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册中信建投证券的公开职位分区。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
