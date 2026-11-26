import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourcePlugin } from './catalog.js';
import { createDewuAdapter, createDewuSocialAdapter } from './campus/index.js';
import { createInlineChannelViewAdapter } from '../../shared/channel-view/index.js';

/** 得物执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  plugin: companySourcePlugin,
  registerAdapters(registry) {
    registry.register(createDewuSocialAdapter());
    registry.register(
      createInlineChannelViewAdapter({
        key: 'dewu.campus',
        channel: 'campus',
        base: createDewuAdapter,
      }),
    );
    registry.register(
      createInlineChannelViewAdapter({
        key: 'dewu.intern',
        channel: 'intern',
        base: createDewuAdapter,
      }),
    );
  },
};
