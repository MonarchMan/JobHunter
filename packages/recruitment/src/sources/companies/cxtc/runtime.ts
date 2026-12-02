import { createBeisenCompanyRuntime } from '../../shared/beisen/runtime.js';
import { companySourceMember, socialMember } from './catalog.js';
import { createCxtcCampusAdapter } from './campus.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';

/** 将本公司已声明的公开渠道绑定到北森分页适配器。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    ...createBeisenCompanyRuntime(socialMember).adapters,
    'cxtc.campus': (registry) => {
      registry.register(createCxtcCampusAdapter());
    },
  },
};
