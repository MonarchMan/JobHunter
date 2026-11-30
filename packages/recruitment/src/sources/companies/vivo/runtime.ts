import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createVivoSocialAdapter } from './social/index.js';
import { createVivoCampusAdapter, createVivoInternAdapter } from './campus/index.js';

/** vivo执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'vivo.social': (registry) => {
      registry.register(createVivoSocialAdapter());
    },
    'vivo.intern': (registry) => {
      registry.register(createVivoInternAdapter());
    },
    'vivo.campus': (registry) => {
      registry.register(createVivoCampusAdapter());
    },
  },
};
