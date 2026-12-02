import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createSmicAdapter } from './adapter.js';

/** 中芯国际的采集实现与其纯公司目录绑定，仅在执行宿主注册。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'smic.intern': (registry) => {
      registry.register(createSmicAdapter('intern'));
    },
    'smic.campus': (registry) => {
      registry.register(createSmicAdapter('campus'));
    },
    'smic.social': (registry) => {
      registry.register(createSmicAdapter('social'));
    },
  },
};
