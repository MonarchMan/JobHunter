import type { AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createFeishuChannelAdapter } from '../../shared/feishu/adapter.js';
import { companySourceMember } from './catalog.js';

/** 每个匿名门户只采一遍。校园入口保留职位自带的实习与校招分类。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: Object.fromEntries(
    companySourceMember.catalog.flatMap(({ company, channel, sources }) =>
      sources.map((source) => [
        source.adapterKey,
        (registry: AdapterRegistry) => {
          registry.register(
            createFeishuChannelAdapter({
              company: { slug: company.slug, name: company.name },
              channel: channel.type,
              entryUrl: source.baseUrl,
              mixedList: source.recruitmentType === 'mixed',
            }),
          );
        },
      ]),
    ),
  ),
};
