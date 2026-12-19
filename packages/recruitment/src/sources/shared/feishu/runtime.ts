import type { AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import type { SourceChannel } from '../../catalog/types.js';
import { createFeishuChannelAdapter } from './adapter.js';

/** 按目录装配飞书官网。只有已核实的独立分区可以在官网缺少招聘性质时回退。 */
export function createFeishuCompanyRuntime(
  member: CompanySourceMember,
  fallback: Partial<Record<SourceChannel, 'internship' | 'campus' | 'social'>> = {},
  subjects?: ReadonlyMap<string, 'internship' | 'campus'>,
): CompanySourceRuntime {
  return {
    member,
    adapters: Object.fromEntries(
      member.catalog.flatMap(({ company, channel, sources }) =>
        sources.map((source) => [
          source.adapterKey,
          (registry: AdapterRegistry) => {
            const portalCategory = fallback[channel.type];
            const adapter = createFeishuChannelAdapter({
              key: source.adapterKey,
              company: { slug: company.slug, name: company.name },
              channel: channel.type,
              entryUrl: source.baseUrl,
              mixedList: source.recruitmentType === 'mixed',
              ...(subjects && source.recruitmentType === 'campus' ? { subjects } : {}),
              ...(portalCategory ? { portalCategory } : {}),
            });
            // 实习也可能来自社招门户。元数据描述实际入口，职位仍按官方性质分流。
            registry.register({
              ...adapter,
              metadata: { ...adapter.metadata, recruitmentType: source.recruitmentType },
            });
          },
        ]),
      ),
    ),
  };
}
