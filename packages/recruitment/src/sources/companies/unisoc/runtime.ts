import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createUnisocAdapter } from './adapter.js';

/** 紫光展锐三类协议运行时与纯目录绑定，由宿主统一注册。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'unisoc.intern': (registry) => {
      registry.register(createUnisocAdapter('intern'));
    },
    'unisoc.campus': (registry) => {
      registry.register(createUnisocAdapter('campus'));
    },
    'unisoc.social': (registry) => {
      registry.register(createUnisocAdapter('social'));
    },
  },
};
