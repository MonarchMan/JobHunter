import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createUnitreeAdapter } from './adapter.js';
import { createUnitreeBeisenAdapter } from './beisen.js';

/** 宇树科技的采集运行时，仅在执行宿主加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'unitree.intern.beisen': (registry) => {
      registry.register(createUnitreeBeisenAdapter('intern'));
    },
    'unitree.campus.beisen': (registry) => {
      registry.register(createUnitreeBeisenAdapter('campus'));
    },
    'unitree.social.beisen': (registry) => {
      registry.register(createUnitreeBeisenAdapter('social'));
    },
    'unitree.social': (registry) => {
      registry.register(createUnitreeAdapter());
    },
  },
};
