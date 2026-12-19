import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 读取老虎国际公开分区，海外职位由本地准入策略处理。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
