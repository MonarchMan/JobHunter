import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import type { AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import { createMokaAdapter } from '../../shared/moka/runtime.js';
import { companySourceMember } from './catalog.js';
import { createEnvisionSocialAdapter } from './social.js';

/** 同集团门户的详情必须展示远景能源部门，防止其他业务主体误入。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: Object.fromEntries(
    companySourceMember.catalog.flatMap(({ company, channel, sources }) =>
      sources.map((source) => [
        source.adapterKey,
        (registry: AdapterRegistry) => {
          registry.register(
            channel.type === 'social'
              ? createEnvisionSocialAdapter()
              : createMokaAdapter(
                  { slug: company.slug, name: company.name },
                  source.adapterKey,
                  channel.type,
                  source.baseUrl,
                  '远景能源',
                ),
          );
        },
      ]),
    ),
  ),
};
