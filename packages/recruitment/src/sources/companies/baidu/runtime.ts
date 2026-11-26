import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import { createBaiduAdapter, createBaiduSocialAdapter } from './campus/index.js';
import { createInlineChannelViewAdapter } from '../../shared/channel-view/index.js';

/** 百度执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createBaiduSocialAdapter());
    registry.register(
      createInlineChannelViewAdapter({
        key: 'baidu.campus',
        channel: 'campus',
        base: createBaiduAdapter,
      }),
    );
    registry.register(
      createInlineChannelViewAdapter({
        key: 'baidu.intern',
        channel: 'intern',
        base: createBaiduAdapter,
      }),
    );
  },
};
