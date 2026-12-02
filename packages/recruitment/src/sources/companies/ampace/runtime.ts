import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember, site } from './catalog.js';

/** 新能安的招聘套件按公开类别注册到 Worker。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember, site);
