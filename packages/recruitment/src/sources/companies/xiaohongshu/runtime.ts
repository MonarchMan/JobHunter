import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import { createXiaohongshuAdapter, createXiaohongshuSocialAdapter } from './campus/index.js';
import { createInlineChannelViewAdapter } from '../../shared/channel-view/index.js';

/** 小红书执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createXiaohongshuSocialAdapter());
    registry.register(
      createInlineChannelViewAdapter({
        key: 'xiaohongshu.campus',
        channel: 'campus',
        base: createXiaohongshuAdapter,
      }),
    );
    registry.register(
      createInlineChannelViewAdapter({
        key: 'xiaohongshu.intern',
        channel: 'intern',
        base: createXiaohongshuAdapter,
      }),
    );
  },
};
