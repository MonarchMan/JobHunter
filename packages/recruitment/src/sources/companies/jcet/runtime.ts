import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createJcetSocialAdapter } from './adapter.js';
/** 长电只注册集团官网提供且用户已确认类别的社会招聘入口。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'jcet.social': (registry) => {
      registry.register(createJcetSocialAdapter());
    },
  },
};
