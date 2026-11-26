import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import { createAlibabaAdapter, createAlibabaSocialAdapter } from './campus/index.js';
import { createInlineChannelViewAdapter } from '../../shared/channel-view/index.js';

/** 阿里巴巴执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(
      createInlineChannelViewAdapter({
        key: 'alibaba.campus',
        channel: 'campus',
        base: createAlibabaAdapter,
      }),
    );
    registry.register(createAlibabaSocialAdapter());
    registry.register(
      createInlineChannelViewAdapter({
        key: 'alibaba.intern',
        channel: 'intern',
        base: createAlibabaAdapter,
      }),
    );
  },
};
