import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { mergeOfficialPortals } from '../../shared/merge-portals.js';
import { createMokaAdapter } from '../../shared/moka/adapter.js';
import { companySourceMember } from './catalog.js';

/** 两个社会站均混发实习与全职，先依据职位性质分流，再在每个渠道合并跨站重复编号。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'robosense.intern': (registry) => {
      registry.register(
        mergeOfficialPortals(
          ['intern', createMokaAdapter('robosense.intern')],
          ['social', createMokaAdapter('robosense.intern.social')],
        ),
      );
    },
    'robosense.intern.talent': (registry) => {
      registry.register(createMokaAdapter('robosense.intern.talent'));
    },
    'robosense.campus': (registry) => {
      registry.register(createMokaAdapter('robosense.campus'));
    },
    'robosense.campus.talent': (registry) => {
      registry.register(createMokaAdapter('robosense.campus.talent'));
    },
    'robosense.social': (registry) => {
      registry.register(
        mergeOfficialPortals(
          ['social', createMokaAdapter('robosense.social')],
          ['intern', createMokaAdapter('robosense.social.intern')],
        ),
      );
    },
  },
};
