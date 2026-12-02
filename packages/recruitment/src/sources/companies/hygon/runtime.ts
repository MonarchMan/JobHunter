import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createMokaAdapter } from '../../shared/moka/adapter.js';
/** 海光信息仅注册已核实的来源，未核实类别不提供空适配器。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'hygon.social': (registry) => {
      registry.register(createMokaAdapter('hygon.social'));
    },
  },
};
