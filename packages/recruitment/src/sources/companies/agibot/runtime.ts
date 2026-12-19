import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 先按官方招聘类型分流，只有缺少类型的记录使用独立门户的分类。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember, {
  intern: 'internship',
  campus: 'campus',
  social: 'social',
});
