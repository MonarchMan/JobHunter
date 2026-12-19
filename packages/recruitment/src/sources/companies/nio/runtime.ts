import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createFeishuChannelAdapter } from '../../shared/feishu/adapter.js';
import { createNioInternAdapter } from './adapter.js';

/** 蔚来的执行入口；仅在 Worker 装配时加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'nio.intern': (registry) => {
      registry.register(createNioInternAdapter());
    },
    'nio.campus': (registry) => {
      registry.register(
        createFeishuChannelAdapter({
          company: { slug: 'nio', name: '蔚来' },
          direction: 'functionCategory',
          channel: 'campus',
          entryUrl: 'https://nio.jobs.feishu.cn/campus/position/list',
        }),
      );
    },
    'nio.social': (registry) => {
      registry.register(
        createFeishuChannelAdapter({
          company: { slug: 'nio', name: '蔚来' },
          direction: 'functionCategory',
          channel: 'social',
          entryUrl: 'https://nio.jobs.feishu.cn/index/position/list',
        }),
      );
    },
  },
};
