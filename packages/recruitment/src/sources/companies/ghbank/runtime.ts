import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册广东华兴银行的三个公开招聘分区。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
