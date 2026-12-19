import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册三井住友银行中国区招聘分区。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
