import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createLixiangAdapter, createLixiangSocialInternAdapter } from './adapter.js';

/** 理想的执行入口；仅在 Worker 装配时加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'lixiang.intern': (registry) => {
      registry.register(createLixiangAdapter('intern'));
    },
    'lixiang.intern.social': (registry) => {
      registry.register(createLixiangSocialInternAdapter());
    },
    'lixiang.campus': (registry) => {
      registry.register(createLixiangAdapter('campus'));
    },
    'lixiang.social': (registry) => {
      registry.register(createLixiangAdapter('social'));
    },
  },
};
