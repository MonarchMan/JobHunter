import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 读取英雄游戏官方招聘性质，区分实习和应届职位。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
