import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createHorizonAdapter } from './adapter.js';

/** 地平线的执行入口；仅在 Worker 装配时加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'horizon.intern': (registry) => {
      registry.register(createHorizonAdapter('intern'));
    },
    'horizon.campus': (registry) => {
      registry.register(createHorizonAdapter('campus'));
    },
    'horizon.social': (registry) => {
      registry.register(createHorizonAdapter('social'));
    },
  },
};
