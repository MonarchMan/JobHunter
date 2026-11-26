import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import { createQihoo360SocialAdapter } from './social/index.js';
import { createQihoo360CampusAdapter, createQihoo360InternAdapter } from './campus/index.js';

/** 360执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createQihoo360SocialAdapter());
    registry.register(createQihoo360InternAdapter());
    registry.register(createQihoo360CampusAdapter());
  },
};
