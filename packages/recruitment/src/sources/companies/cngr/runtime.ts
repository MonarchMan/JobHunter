import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember, site } from './catalog.js';

/** 中伟新材料的官方招聘来源执行入口。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember, site);
