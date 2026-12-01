import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createDjiAdapter } from './adapter.js';

/** 大疆的采集运行时，仅在执行宿主加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'dji.intern': (registry) => {
      registry.register(createDjiAdapter('intern'));
    },
    'dji.campus': (registry) => {
      registry.register(createDjiAdapter('campus'));
    },
    'dji.social': (registry) => {
      registry.register(createDjiAdapter('social'));
    },
  },
};
