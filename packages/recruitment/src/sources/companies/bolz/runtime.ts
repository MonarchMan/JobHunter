import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember, site } from './catalog.js';

/** 注册柳州银行公开招聘分区。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember, site);
