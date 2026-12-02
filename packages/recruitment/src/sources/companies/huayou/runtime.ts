import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember, site } from './catalog.js';

/** 华友钴业三个物理列表分别注册到招聘运行时。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember, site);
