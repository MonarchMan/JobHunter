import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createBaiduAdapter, createBaiduSocialAdapter } from './campus/index.js';
import { createInlineChannelViewAdapter } from '../../shared/channel-view/index.js';

/** 百度执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'baidu.social': (registry) => {
      registry.register(createBaiduSocialAdapter());
    },
    'baidu.campus': (registry) => {
      registry.register(
        createInlineChannelViewAdapter({
          key: 'baidu.campus',
          channel: 'campus',
          base: createBaiduAdapter,
        }),
      );
    },
    'baidu.intern': (registry) => {
      registry.register(
        createInlineChannelViewAdapter({
          key: 'baidu.intern',
          channel: 'intern',
          base: createBaiduAdapter,
        }),
      );
    },
  },
};
