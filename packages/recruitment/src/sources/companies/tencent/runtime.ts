import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import { createTencentCampusAdapter, createTencentInternAdapter } from './intern/index.js';
import { createTencentAdapter } from './social/index.js';

/** 腾讯执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createTencentAdapter());
    registry.register(createTencentInternAdapter());
    registry.register(createTencentCampusAdapter());
  },
};
