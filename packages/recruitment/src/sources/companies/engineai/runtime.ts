import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 按众擎官网招聘类型分流。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
