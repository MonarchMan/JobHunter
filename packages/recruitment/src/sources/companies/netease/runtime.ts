import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createNeteaseInternAdapter } from './intern/index.js';
import { createNeteaseSocialAdapter } from './social/index.js';
import {
  createNeteaseCampusGamesAdapter,
  createNeteaseCampusInternetAdapter,
  createNeteaseCampusLeihuoAdapter,
} from './campus/index.js';

/** 网易执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'netease.intern': (registry) => {
      registry.register(createNeteaseInternAdapter());
    },
    'netease.social': (registry) => {
      registry.register(createNeteaseSocialAdapter());
    },
    'netease.campus.internet': (registry) => {
      registry.register(createNeteaseCampusInternetAdapter());
    },
    'netease.campus.games': (registry) => {
      registry.register(createNeteaseCampusGamesAdapter());
    },
    'netease.campus.leihuo': (registry) => {
      registry.register(createNeteaseCampusLeihuoAdapter());
    },
  },
};
