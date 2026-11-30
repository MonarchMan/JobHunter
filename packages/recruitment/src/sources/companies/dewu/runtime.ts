import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createDewuAdapter, createDewuSocialAdapter } from './campus/index.js';
import { createInlineChannelViewAdapter } from '../../shared/channel-view/index.js';

/** 得物执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'dewu.social': (registry) => {
      registry.register(createDewuSocialAdapter());
    },
    'dewu.campus': (registry) => {
      registry.register(
        createInlineChannelViewAdapter({
          key: 'dewu.campus',
          channel: 'campus',
          base: createDewuAdapter,
        }),
      );
    },
    'dewu.intern': (registry) => {
      registry.register(
        createInlineChannelViewAdapter({
          key: 'dewu.intern',
          channel: 'intern',
          base: createDewuAdapter,
        }),
      );
    },
  },
};
