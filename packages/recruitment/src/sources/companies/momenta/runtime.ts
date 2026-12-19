import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createFeishuChannelAdapter } from '../../shared/feishu/adapter.js';
import { createMomentaCampusAdapter } from './adapter.js';

/** Momenta的执行入口；仅在 Worker 装配时加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'momenta.intern': (registry) => {
      registry.register(
        createFeishuChannelAdapter({
          company: { slug: 'momenta', name: 'Momenta' },
          direction: 'category',
          channel: 'intern',
          entryUrl: 'https://momenta.jobs.feishu.cn/intern/position/list',
          portalCategory: 'internship',
        }),
      );
    },
    'momenta.campus': (registry) => {
      registry.register(createMomentaCampusAdapter());
    },
    'momenta.social': (registry) => {
      registry.register(
        createFeishuChannelAdapter({
          company: { slug: 'momenta', name: 'Momenta' },
          direction: 'category',
          channel: 'social',
          entryUrl: 'https://momenta.jobs.feishu.cn/talent/position/list',
          portalCategory: 'social',
        }),
      );
    },
  },
};
