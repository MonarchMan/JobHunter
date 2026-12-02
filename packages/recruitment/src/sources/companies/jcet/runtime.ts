import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createJcetCampusAdapter, createJcetSocialAdapter } from './adapter.js';
/** 长电注册官方校园专题及用户确认的社会招聘入口。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'jcet.campus': (registry) => {
      registry.register(createJcetCampusAdapter());
    },
    'jcet.social': (registry) => {
      registry.register(createJcetSocialAdapter());
    },
  },
};
