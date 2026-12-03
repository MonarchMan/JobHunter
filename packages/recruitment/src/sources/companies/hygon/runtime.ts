import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createMokaAdapter } from '../../shared/moka/adapter.js';
/** 海光信息的校招与社招独立注册，实习暂不提供适配器。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'hygon.campus': (registry) => {
      registry.register(createMokaAdapter('hygon.campus'));
    },
    'hygon.social': (registry) => {
      registry.register(createMokaAdapter('hygon.social'));
    },
  },
};
