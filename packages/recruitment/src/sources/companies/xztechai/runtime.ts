import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册曦智科技的三个公开分区。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
