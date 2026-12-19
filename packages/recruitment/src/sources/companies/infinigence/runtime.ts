import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 无问芯穹职位按官网性质分流。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
