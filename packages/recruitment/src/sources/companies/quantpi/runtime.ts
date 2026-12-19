import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 量派社会招聘按官网招聘性质校验。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
