import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createJdCampusAdapter, createJdInternAdapter } from './campus/index.js';
import { createJdAdapter } from './social/index.js';

/** 京东执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'jd.intern': (registry) => {
      registry.register(createJdInternAdapter());
    },
    'jd.campus': (registry) => {
      registry.register(createJdCampusAdapter());
    },
    'jd.social': (registry) => {
      registry.register(createJdAdapter());
    },
  },
};
