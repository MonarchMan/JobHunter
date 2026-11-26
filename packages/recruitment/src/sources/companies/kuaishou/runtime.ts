import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import {
  createKuaishouSocialAdapter,
  createKuaishouInternAdapter,
  createKuaishouCampusInternAdapter,
  createKuaishouCampusAdapter,
} from './index.js';

/** 快手执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createKuaishouSocialAdapter());
    registry.register(createKuaishouInternAdapter());
    registry.register(createKuaishouCampusInternAdapter());
    registry.register(createKuaishouCampusAdapter());
  },
};
