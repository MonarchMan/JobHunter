import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册方正证券的三个公开招聘渠道。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
