import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember, site } from './catalog.js';

/** 注册台州银行三个公开招聘分区。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember, site);
