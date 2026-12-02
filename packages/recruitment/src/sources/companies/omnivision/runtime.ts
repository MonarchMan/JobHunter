import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createOmnivisionAdapter } from './adapter.js';

/** 豪威集团三类协议运行时与纯目录绑定，由宿主统一注册。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'omnivision.intern': (registry) => {
      registry.register(createOmnivisionAdapter('intern'));
    },
    'omnivision.campus': (registry) => {
      registry.register(createOmnivisionAdapter('campus'));
    },
    'omnivision.social': (registry) => {
      registry.register(createOmnivisionAdapter('social'));
    },
  },
};
