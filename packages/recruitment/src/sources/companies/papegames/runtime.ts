import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 使用叠纸自有域名下的飞书门户，按实习性质优先于父类的规则分流。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
