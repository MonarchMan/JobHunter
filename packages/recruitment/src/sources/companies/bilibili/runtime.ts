import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import { createBilibiliCampusAdapter } from './campus/index.js';
import { createBilibiliInternAdapter } from './intern/index.js';
import { createBilibiliSocialAdapter } from './social/index.js';

/** 哔哩哔哩执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createBilibiliSocialAdapter());
    registry.register(createBilibiliCampusAdapter());
    registry.register(createBilibiliInternAdapter());
  },
};
