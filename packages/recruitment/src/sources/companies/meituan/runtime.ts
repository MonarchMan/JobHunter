import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createMeituanCampusAdapter, createMeituanInternAdapter } from './intern/index.js';
import { createMeituanAdapter } from './social/index.js';

/** 美团执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'meituan.social': (registry) => {
      registry.register(createMeituanAdapter());
    },
    'meituan.intern': (registry) => {
      registry.register(createMeituanInternAdapter());
    },
    'meituan.campus': (registry) => {
      registry.register(createMeituanCampusAdapter());
    },
  },
};
