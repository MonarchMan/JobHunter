import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import {
  createMihoyoSocialAdapter,
  createMihoyoInternAdapter,
  createMihoyoCampusAdapter,
} from './index.js';

/** 米哈游执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'mihoyo.social': (registry) => {
      registry.register(createMihoyoSocialAdapter());
    },
    'mihoyo.intern': (registry) => {
      registry.register(createMihoyoInternAdapter());
    },
    'mihoyo.campus': (registry) => {
      registry.register(createMihoyoCampusAdapter());
    },
  },
};
