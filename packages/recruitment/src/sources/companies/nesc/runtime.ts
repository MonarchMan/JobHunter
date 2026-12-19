import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册东北证券三个独立招聘分区。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
