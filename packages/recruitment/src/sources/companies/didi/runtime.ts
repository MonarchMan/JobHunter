import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import {
  createDidiSocialAdapter,
  createDidiInternAdapter,
  createDidiCampusAdapter,
  createDidiCampusEliteAdapter,
} from './index.js';

/** 滴滴执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createDidiSocialAdapter());
    registry.register(createDidiInternAdapter());
    registry.register(createDidiCampusAdapter());
    registry.register(createDidiCampusEliteAdapter());
  },
};
