import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember, site } from './catalog.js';

/** 亿纬锂能按招聘分区注册三个物理来源。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember, site);
