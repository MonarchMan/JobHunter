import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import { createNeteaseInternAdapter } from './intern/index.js';
import { createNeteaseSocialAdapter } from './social/index.js';
import {
  createNeteaseCampusGamesAdapter,
  createNeteaseCampusInternetAdapter,
  createNeteaseCampusLeihuoAdapter,
} from './campus/index.js';

/** 网易执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createNeteaseInternAdapter());
    registry.register(createNeteaseSocialAdapter());
    registry.register(createNeteaseCampusInternetAdapter());
    registry.register(createNeteaseCampusGamesAdapter());
    registry.register(createNeteaseCampusLeihuoAdapter());
  },
};
