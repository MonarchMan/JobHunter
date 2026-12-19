import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 按星动纪元官方招聘性质读取社招职位。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
