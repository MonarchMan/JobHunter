import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createFeishuChannelAdapter } from '../../shared/feishu/adapter.js';

/** 小鹏的执行入口；仅在 Worker 装配时加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'xpeng.intern': (registry) => {
      registry.register(
        createFeishuChannelAdapter({
          company: { slug: 'xpeng', name: '小鹏' },
          direction: 'category',
          channel: 'intern',
          entryUrl: 'https://xiaopeng.jobs.feishu.cn/campus/position/list',
        }),
      );
    },
    'xpeng.campus': (registry) => {
      registry.register(
        createFeishuChannelAdapter({
          company: { slug: 'xpeng', name: '小鹏' },
          direction: 'category',
          channel: 'campus',
          entryUrl: 'https://xiaopeng.jobs.feishu.cn/campus/position/list',
        }),
      );
    },
    'xpeng.social': (registry) => {
      registry.register(
        createFeishuChannelAdapter({
          company: { slug: 'xpeng', name: '小鹏' },
          direction: 'functionCategory',
          channel: 'social',
          entryUrl: 'https://xiaopeng.jobs.feishu.cn/index/position/list',
        }),
      );
    },
  },
};
