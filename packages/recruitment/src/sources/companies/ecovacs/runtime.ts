import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createMokaCardCompanyRuntime } from '../../shared/moka/cards.js';
import { createEcovacsCampusAdapter } from './campus.js';
import { companySourceMember } from './catalog.js';

/** 只把官网社招入口交给 Moka，校园专题使用独立的清单与详情契约。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    ...createMokaCardCompanyRuntime({
      ...companySourceMember,
      catalog: companySourceMember.catalog.filter((entry) => entry.channel.type === 'social'),
    }).adapters,
    'ecovacs.campus': (registry) => {
      registry.register(createEcovacsCampusAdapter());
    },
  },
};
