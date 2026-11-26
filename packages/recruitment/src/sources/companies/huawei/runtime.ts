import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import { createHuaweiAdapter, createHuaweiCampusAdapter } from './campus/index.js';
import { createHuaweiSocialAdapter } from './social/index.js';

/** 华为执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createHuaweiAdapter());
    registry.register(createHuaweiCampusAdapter());
    registry.register(createHuaweiSocialAdapter());
  },
};
