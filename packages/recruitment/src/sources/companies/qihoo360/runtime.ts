import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createQihoo360SocialAdapter } from './social/index.js';
import { createQihoo360CampusAdapter, createQihoo360InternAdapter } from './campus/index.js';

/** 360执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'qihoo360.social': (registry) => {
      registry.register(createQihoo360SocialAdapter());
    },
    'qihoo360.intern': (registry) => {
      registry.register(createQihoo360InternAdapter());
    },
    'qihoo360.campus': (registry) => {
      registry.register(createQihoo360CampusAdapter());
    },
  },
};
