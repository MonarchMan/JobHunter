import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createBydAdapter } from './adapter.js';

/** 比亚迪的执行入口；仅在 Worker 装配时加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'byd.intern': (registry) => {
      registry.register(createBydAdapter('intern'));
    },
    'byd.campus': (registry) => {
      registry.register(createBydAdapter('campus'));
    },
    'byd.social': (registry) => {
      registry.register(createBydAdapter('social'));
    },
  },
};
