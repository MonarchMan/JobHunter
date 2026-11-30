import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createBilibiliCampusAdapter } from './campus/index.js';
import { createBilibiliInternAdapter } from './intern/index.js';
import { createBilibiliSocialAdapter } from './social/index.js';

/** 哔哩哔哩执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'bilibili.social': (registry) => {
      registry.register(createBilibiliSocialAdapter());
    },
    'bilibili.campus': (registry) => {
      registry.register(createBilibiliCampusAdapter());
    },
    'bilibili.intern': (registry) => {
      registry.register(createBilibiliInternAdapter());
    },
  },
};
