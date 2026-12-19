import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 深势科技只启用公开分区，不使用内部推荐入口。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
