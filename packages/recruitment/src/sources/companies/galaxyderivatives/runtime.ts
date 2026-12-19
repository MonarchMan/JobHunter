import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 装配银河德睿的独立社招站。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
