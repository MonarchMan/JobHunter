import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createTencentCampusAdapter, createTencentInternAdapter } from './intern/index.js';
import { createTencentAdapter } from './social/index.js';

/** 腾讯执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'tencent.social': (registry) => {
      registry.register(createTencentAdapter());
    },
    'tencent.intern': (registry) => {
      registry.register(createTencentInternAdapter());
    },
    'tencent.campus': (registry) => {
      registry.register(createTencentCampusAdapter());
    },
  },
};
