import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 读取莉莉丝官网各分区的职位招聘性质。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
