import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import { createJdCampusAdapter, createJdInternAdapter } from './campus/index.js';
import { createJdAdapter } from './social/index.js';

/** 京东执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createJdInternAdapter());
    registry.register(createJdCampusAdapter());
    registry.register(createJdAdapter());
  },
};
