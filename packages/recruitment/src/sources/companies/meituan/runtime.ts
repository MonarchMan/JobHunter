import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import { createMeituanCampusAdapter, createMeituanInternAdapter } from './intern/index.js';
import { createMeituanAdapter } from './social/index.js';

/** 美团执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createMeituanAdapter());
    registry.register(createMeituanInternAdapter());
    registry.register(createMeituanCampusAdapter());
  },
};
