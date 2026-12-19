import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册星纵物联校招和社招适配器。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
