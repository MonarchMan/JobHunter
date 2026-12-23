import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createFeishuChannelAdapter } from '../../shared/feishu/adapter.js';
import { mergeFeishuPortals } from '../../shared/feishu/merge-portals.js';
import { campus, companySourceMember, intern, social } from './catalog.js';

const company = { slug: 'hesai', name: '禾赛科技' };

/** 两个门户均有实习和正式职位，同一职位优先使用对应性质的主门户地址。 */
function studentChannel(
  channel: 'intern' | 'campus',
): ReturnType<typeof createFeishuChannelAdapter> {
  const first = createFeishuChannelAdapter({ company, channel, entryUrl: intern });
  const second = createFeishuChannelAdapter({ company, channel, entryUrl: campus });
  return channel === 'intern'
    ? mergeFeishuPortals(['intern', first], ['campus', second])
    : mergeFeishuPortals(['campus', second], ['intern', first]);
}

/** 社招门户也在发布独立实习，实际门户类型与职位性质分开保存。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'hesai.intern': (registry) => {
      registry.register(studentChannel('intern'));
    },
    'hesai.campus': (registry) => {
      registry.register(studentChannel('campus'));
    },
    'hesai.intern.social': (registry) => {
      const adapter = createFeishuChannelAdapter({
        company,
        key: 'hesai.intern.social',
        direction: 'category',
        channel: 'intern',
        entryUrl: social,
      });
      registry.register({
        ...adapter,
        metadata: { ...adapter.metadata, recruitmentType: 'social' },
      });
    },
    'hesai.social': (registry) => {
      registry.register(
        createFeishuChannelAdapter({
          company,
          channel: 'social',
          entryUrl: social,
          direction: 'category',
        }),
      );
    },
  },
};
