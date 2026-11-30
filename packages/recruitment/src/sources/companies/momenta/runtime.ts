import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createFeishuChannelAdapter } from '../../shared/feishu/adapter.js';

/** Momenta的执行入口；仅在 Worker 装配时加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'momenta.intern': (registry) => {
      registry.register(
        createFeishuChannelAdapter({
          company: { slug: 'momenta', name: 'Momenta' },
          channel: 'intern',
          entryUrl: 'https://momenta.jobs.feishu.cn/intern/position/list',
          portalCategory: 'internship',
        }),
      );
    },
    'momenta.campus': (registry) => {
      registry.register(
        createFeishuChannelAdapter({
          company: { slug: 'momenta', name: 'Momenta' },
          channel: 'campus',
          entryUrl: 'https://momenta.jobs.feishu.cn/campus/position/list',
          portalCategory: 'campus',
        }),
      );
    },
    'momenta.social': (registry) => {
      registry.register(
        createFeishuChannelAdapter({
          company: { slug: 'momenta', name: 'Momenta' },
          channel: 'social',
          entryUrl: 'https://momenta.jobs.feishu.cn/talent/position/list',
          portalCategory: 'social',
        }),
      );
    },
  },
};
