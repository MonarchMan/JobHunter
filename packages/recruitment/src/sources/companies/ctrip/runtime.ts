import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import {
  createCtripSocialAdapter,
  createCtripInternAdapter,
  createCtripCampusAdapter,
} from './index.js';

/** 携程执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createCtripSocialAdapter());
    registry.register(createCtripInternAdapter());
    registry.register(createCtripCampusAdapter());
  },
};
