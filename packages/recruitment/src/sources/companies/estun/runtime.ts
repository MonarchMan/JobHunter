import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createEstunAdapter } from './adapter.js';

/** 埃斯顿的采集运行时，仅在执行宿主加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'estun.intern': (registry) => {
      registry.register(createEstunAdapter('intern'));
    },
    'estun.campus': (registry) => {
      registry.register(createEstunAdapter('campus'));
    },
    'estun.social': (registry) => {
      registry.register(createEstunAdapter('social'));
    },
  },
};
