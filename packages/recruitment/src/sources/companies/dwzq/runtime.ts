import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册东吴证券的校招与社招。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
