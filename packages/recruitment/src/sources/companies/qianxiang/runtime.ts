import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 根据千象资产公开职位性质区分实习和全职。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
