import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 爱诗科技公开门户的 301 实习与 101 全职分别同步。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
