import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createDayeeAdapter } from './adapter.js';

/** 每个已声明的物理分区只注册一个列表和详情处理器。 */
export function createDayeeRuntime(member: CompanySourceMember): CompanySourceRuntime {
  if (member.protocol?.kind !== 'dayee')
    throw new TypeError(`Expected Dayee protocol: ${member.key}`);
  // 1、同一逻辑渠道的多个分区按物理来源键逐个核对，每个站点只允许绑定一次。
  const sites = new Map(Object.entries(member.protocol.sites));
  const adapters: Record<string, CompanySourceRuntime['adapters'][string]> = {};
  for (const { company, channel, sources } of member.catalog) {
    for (const { adapterKey, baseUrl } of sources) {
      const site = sites.get(adapterKey);
      if (site?.entryUrl !== baseUrl) throw new TypeError(`Dayee site mismatch: ${adapterKey}`);
      sites.delete(adapterKey);
      adapters[adapterKey] = (registry) => {
        registry.register(
          createDayeeAdapter(
            { slug: company.slug, name: company.name },
            channel.type,
            site,
            adapterKey,
            true,
          ),
        );
      };
    }
  }
  // 2、禁止仅在协议中新增未进入目录、无法调度的分区。
  if (sites.size) throw new TypeError(`Undeclared Dayee site: ${member.key}`);
  return { member, adapters };
}
