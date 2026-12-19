import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 面壁智能的公开飞书列表提供完整正文。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
