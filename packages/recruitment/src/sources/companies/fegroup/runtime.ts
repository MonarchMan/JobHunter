import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember, site } from './catalog.js';

/** 对集团公开的三个物理分区分别注册目录对应的适配器。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember, site);
