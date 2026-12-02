import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createMokaAdapter } from '../../shared/moka/adapter.js';
/** 中微公司仅注册已核实的来源，未核实类别不提供空适配器。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'amec.intern': (registry) => {
      registry.register(createMokaAdapter('amec.intern'));
    },
    'amec.campus': (registry) => {
      registry.register(createMokaAdapter('amec.campus'));
    },
    'amec.social': (registry) => {
      registry.register(createMokaAdapter('amec.social'));
    },
  },
};
