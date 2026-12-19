import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 极佳科技仅采集经过官方招聘类型确认的社招记录。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
