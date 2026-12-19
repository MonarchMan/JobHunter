import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 出门问问官网社会招聘。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
