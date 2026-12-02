import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember, site } from './catalog.js';

/** 力神电池校园与社会招聘共用已验证的大易公开列表、详情适配器。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember, site);
