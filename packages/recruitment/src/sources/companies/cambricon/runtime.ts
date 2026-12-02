import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createMokaAdapter } from '../../shared/moka/adapter.js';
/** 寒武纪仅注册已核实的来源，未核实类别不提供空适配器。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'cambricon.intern': (registry) => {
      registry.register(createMokaAdapter('cambricon.intern'));
    },
    'cambricon.campus': (registry) => {
      registry.register(createMokaAdapter('cambricon.campus'));
    },
    'cambricon.social': (registry) => {
      registry.register(createMokaAdapter('cambricon.social'));
    },
  },
};
