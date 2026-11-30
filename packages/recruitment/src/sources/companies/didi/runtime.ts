import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import {
  createDidiSocialAdapter,
  createDidiInternAdapter,
  createDidiCampusAdapter,
  createDidiCampusEliteAdapter,
} from './index.js';

/** 滴滴执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'didi.social': (registry) => {
      registry.register(createDidiSocialAdapter());
    },
    'didi.intern': (registry) => {
      registry.register(createDidiInternAdapter());
    },
    'didi.campus': (registry) => {
      registry.register(createDidiCampusAdapter());
    },
    'didi.campus.elite': (registry) => {
      registry.register(createDidiCampusEliteAdapter());
    },
  },
};
