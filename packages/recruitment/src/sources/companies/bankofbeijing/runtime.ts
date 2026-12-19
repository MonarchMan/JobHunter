import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册北京银行的公开校招与社招。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
