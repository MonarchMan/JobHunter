import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 读取波克招聘官网，按招聘性质分流校园职位。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
