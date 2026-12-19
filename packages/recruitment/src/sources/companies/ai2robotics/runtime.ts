import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 读取智平方官网招聘类型。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
