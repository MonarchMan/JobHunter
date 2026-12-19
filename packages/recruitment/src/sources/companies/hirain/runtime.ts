import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { mergeOfficialPortals } from '../../shared/merge-portals.js';
import { createMokaAdapter } from '../../shared/moka/adapter.js';
import { companySourceMember } from './catalog.js';

/** 专项站与主站有重复和独有职位，按官网 UUID 取并集，保留首次命中的详情地址。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'hirain.intern': (registry) => {
      registry.register(createMokaAdapter('hirain.intern'));
    },
    'hirain.campus': (registry) => {
      registry.register(
        mergeOfficialPortals(
          ['campus', createMokaAdapter('hirain.campus')],
          ['robot', createMokaAdapter('hirain.campus.robot')],
        ),
      );
    },
    'hirain.social': (registry) => {
      registry.register(
        mergeOfficialPortals(
          ['social', createMokaAdapter('hirain.social')],
          ['main', createMokaAdapter('hirain.social.main')],
          ['overseas', createMokaAdapter('hirain.social.overseas')],
        ),
      );
    },
  },
};
