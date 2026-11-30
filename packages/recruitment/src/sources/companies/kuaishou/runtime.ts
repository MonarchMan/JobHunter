import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import {
  createKuaishouSocialAdapter,
  createKuaishouInternAdapter,
  createKuaishouCampusInternAdapter,
  createKuaishouCampusAdapter,
} from './index.js';

/** 快手执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'kuaishou.social': (registry) => {
      registry.register(createKuaishouSocialAdapter());
    },
    'kuaishou.intern': (registry) => {
      registry.register(createKuaishouInternAdapter());
    },
    'kuaishou.intern.campus': (registry) => {
      registry.register(createKuaishouCampusInternAdapter());
    },
    'kuaishou.campus': (registry) => {
      registry.register(createKuaishouCampusAdapter());
    },
  },
};
