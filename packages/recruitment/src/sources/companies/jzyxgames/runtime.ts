import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 按极致游戏官网招聘性质分流。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
