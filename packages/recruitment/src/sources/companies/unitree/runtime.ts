import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createUnitreeAdapter } from './adapter.js';

/** 宇树科技的采集运行时，仅在执行宿主加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'unitree.social': (registry) => {
      registry.register(createUnitreeAdapter());
    },
  },
};
