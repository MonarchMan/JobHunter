import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 使用百川智能门户的招聘性质区分渠道。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
