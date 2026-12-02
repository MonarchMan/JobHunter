import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember, site } from './catalog.js';

/** 宁德新能源的 Worker 注册入口，与纯目录共用组织条件。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember, site);
