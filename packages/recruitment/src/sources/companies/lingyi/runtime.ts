import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 使用零一万物职位性质分离同一社招门户中的实习职位。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
