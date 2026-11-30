import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import {
  createXiaomiCampusAdapter,
  createXiaomiInternAdapter,
  createXiaomiSocialAdapter,
} from './intern/index.js';

/** 小米执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'xiaomi.intern': (registry) => {
      registry.register(createXiaomiInternAdapter());
    },
    'xiaomi.campus': (registry) => {
      registry.register(createXiaomiCampusAdapter());
    },
    'xiaomi.social': (registry) => {
      registry.register(createXiaomiSocialAdapter());
    },
  },
};
