import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createByteDanceCampusAdapter } from './intern/index.js';
import { createByteDanceAdapter } from './social/index.js';
import { createInlineChannelViewAdapter } from '../../shared/channel-view/index.js';

/** 字节跳动执行入口，仅在 Worker 装配时加载采集实现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'bytedance.social': (registry) => {
      registry.register(createByteDanceAdapter());
    },
    'bytedance.campus': (registry) => {
      registry.register(
        createInlineChannelViewAdapter({
          key: 'bytedance.campus',
          channel: 'campus',
          base: createByteDanceCampusAdapter,
        }),
      );
    },
    'bytedance.intern': (registry) => {
      registry.register(
        createInlineChannelViewAdapter({
          key: 'bytedance.intern',
          channel: 'intern',
          base: createByteDanceCampusAdapter,
        }),
      );
    },
  },
};
