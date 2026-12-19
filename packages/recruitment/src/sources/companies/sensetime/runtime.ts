import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 商汤按职位性质筛选，不根据人才项目名判断招聘类型。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
