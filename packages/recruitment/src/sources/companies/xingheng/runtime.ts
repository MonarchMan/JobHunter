import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 为星恒电源的公开渠道注册北森适配器。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
