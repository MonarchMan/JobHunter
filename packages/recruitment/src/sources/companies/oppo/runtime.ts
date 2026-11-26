import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import { createOppoCampusAdapter, createOppoInternAdapter } from './intern/index.js';
import { createOppoSocialAdapter } from './social/index.js';

/** OPPO执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createOppoInternAdapter());
    registry.register(createOppoCampusAdapter());
    registry.register(createOppoSocialAdapter());
  },
};
