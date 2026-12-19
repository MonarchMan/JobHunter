import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember, site } from './catalog.js';

/** 注册福建海峡银行校招与社招。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember, site);
