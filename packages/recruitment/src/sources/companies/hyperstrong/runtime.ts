import { createMokaAdapter } from '../../shared/moka/runtime.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createHyperstrongCampusAdapter } from './campus.js';
import { SourceError } from '@jobhunter/recruitment/source-contracts';

/** 校招专题直接提供正文，社会招聘逐条访问 Moka 详情。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'hyperstrong.campus': (registry) => {
      registry.register(createHyperstrongCampusAdapter());
    },
    'hyperstrong.social': (registry) => {
      const social = companySourceMember.catalog.find(({ channel }) => channel.type === 'social');
      const source = social?.sources[0];
      if (!social || !source)
        throw new SourceError('invalid_config', 'Missing Hyperstrong social source.');
      registry.register(
        createMokaAdapter(
          { name: social.company.name, slug: social.company.slug },
          source.adapterKey,
          'social',
          source.baseUrl,
        ),
      );
    },
  },
};
