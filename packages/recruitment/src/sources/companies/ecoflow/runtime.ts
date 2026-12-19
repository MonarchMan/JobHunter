import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 每个匿名门户只采一遍。校园入口保留职位自带的实习与校招分类。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
