import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 按星猿哲官网招聘类型分流。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
