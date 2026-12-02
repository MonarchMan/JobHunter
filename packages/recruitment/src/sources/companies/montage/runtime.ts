import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createMontageAdapter } from './adapter.js';
/** 澜起科技仅注册已核实的来源，未核实类别不提供空适配器。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'montage.campus': (registry) => {
      registry.register(createMontageAdapter('campus'));
    },
    'montage.social': (registry) => {
      registry.register(createMontageAdapter('social'));
    },
  },
};
