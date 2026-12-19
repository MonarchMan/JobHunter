import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 读取心动公司招聘官网，按职位性质分流。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
