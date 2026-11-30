import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createXiaohongshuAdapter, createXiaohongshuSocialAdapter } from './campus/index.js';
import { createInlineChannelViewAdapter } from '../../shared/channel-view/index.js';

/** 小红书执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'xiaohongshu.social': (registry) => {
      registry.register(createXiaohongshuSocialAdapter());
    },
    'xiaohongshu.campus': (registry) => {
      registry.register(
        createInlineChannelViewAdapter({
          key: 'xiaohongshu.campus',
          channel: 'campus',
          base: createXiaohongshuAdapter,
        }),
      );
    },
    'xiaohongshu.intern': (registry) => {
      registry.register(
        createInlineChannelViewAdapter({
          key: 'xiaohongshu.intern',
          channel: 'intern',
          base: createXiaohongshuAdapter,
        }),
      );
    },
  },
};
