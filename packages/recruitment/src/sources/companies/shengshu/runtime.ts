import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 生数科技的校招门户与实习入口独立处理。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
