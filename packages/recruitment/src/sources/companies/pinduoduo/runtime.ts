import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createPinduoduoAdapter, createPinduoduoCampusAdapter } from './intern/index.js';

/** 拼多多执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'pinduoduo.intern': (registry) => {
      registry.register(createPinduoduoAdapter());
    },
    'pinduoduo.campus': (registry) => {
      registry.register(createPinduoduoCampusAdapter());
    },
  },
};
