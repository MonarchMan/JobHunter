import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createLeadAdapter } from './adapter.js';

/** 先导智能的采集运行时，仅在执行宿主加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'lead.intern': (registry) => {
      registry.register(createLeadAdapter('intern'));
    },
    'lead.campus': (registry) => {
      registry.register(createLeadAdapter('campus'));
    },
    'lead.social': (registry) => {
      registry.register(createLeadAdapter('social'));
    },
  },
};
