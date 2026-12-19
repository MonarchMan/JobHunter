import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createMokaAdapter } from '../../shared/moka/adapter.js';
import { companySourceMember } from './catalog.js';

/** 招聘性质和地点来自官网公开职位数据，页面标题卡片未呈现这些字段。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'weride.intern': (registry) => {
      registry.register(createMokaAdapter('weride.intern'));
    },
    'weride.intern.social': (registry) => {
      registry.register(createMokaAdapter('weride.intern.social'));
    },
    'weride.campus': (registry) => {
      registry.register(createMokaAdapter('weride.campus'));
    },
    'weride.social': (registry) => {
      registry.register(createMokaAdapter('weride.social'));
    },
  },
};
