import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 只按它石智航官网的招聘性质分流。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
