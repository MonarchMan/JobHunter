import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import { createPinduoduoAdapter, createPinduoduoCampusAdapter } from './intern/index.js';

/** 拼多多执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createPinduoduoAdapter());
    registry.register(createPinduoduoCampusAdapter());
  },
};
