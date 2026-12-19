import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember } from './catalog.js';

/** 中金公司标准详情链接跳到官方定制页面时保留原始职位 UUID。 */
export const companySourceRuntime = createBeisenCompanyRuntime(companySourceMember);
