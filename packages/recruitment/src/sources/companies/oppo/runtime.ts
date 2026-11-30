import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createOppoCampusAdapter, createOppoInternAdapter } from './intern/index.js';
import { createOppoSocialAdapter } from './social/index.js';

/** OPPO执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'oppo.intern': (registry) => {
      registry.register(createOppoInternAdapter());
    },
    'oppo.campus': (registry) => {
      registry.register(createOppoCampusAdapter());
    },
    'oppo.social': (registry) => {
      registry.register(createOppoSocialAdapter());
    },
  },
};
