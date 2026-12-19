import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册稠州银行校招和社招适配器。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
