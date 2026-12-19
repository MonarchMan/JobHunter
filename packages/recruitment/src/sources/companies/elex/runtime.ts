import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 读取智明星通校招和社招官网职位。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
