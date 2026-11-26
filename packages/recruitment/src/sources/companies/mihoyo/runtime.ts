import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import {
  createMihoyoSocialAdapter,
  createMihoyoInternAdapter,
  createMihoyoCampusAdapter,
} from './index.js';

/** 米哈游执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createMihoyoSocialAdapter());
    registry.register(createMihoyoInternAdapter());
    registry.register(createMihoyoCampusAdapter());
  },
};
