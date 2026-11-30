import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import {
  createCtripSocialAdapter,
  createCtripInternAdapter,
  createCtripCampusAdapter,
} from './index.js';

/** 携程执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'ctrip.social': (registry) => {
      registry.register(createCtripSocialAdapter());
    },
    'ctrip.intern': (registry) => {
      registry.register(createCtripInternAdapter());
    },
    'ctrip.campus': (registry) => {
      registry.register(createCtripCampusAdapter());
    },
  },
};
