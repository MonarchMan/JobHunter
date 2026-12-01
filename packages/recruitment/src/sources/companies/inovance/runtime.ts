import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createInovanceAdapter } from './adapter.js';

/** 汇川技术的采集运行时，仅在执行宿主加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'inovance.intern': (registry) => {
      registry.register(createInovanceAdapter('intern'));
    },
    'inovance.campus': (registry) => {
      registry.register(createInovanceAdapter('campus'));
    },
    'inovance.social': (registry) => {
      registry.register(createInovanceAdapter('social'));
    },
  },
};
