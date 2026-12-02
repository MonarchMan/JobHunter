import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createDayeeAdapter } from './adapter.js';
import { dayeeSource, type DayeeCompany } from '../../catalog/definitions/dayee.js';

/** 每个已声明的物理分区只注册一个列表和详情处理器。 */
export function createDayeeRuntime(
  member: CompanySourceMember,
  input: DayeeCompany,
): CompanySourceRuntime {
  const adapters: Record<string, CompanySourceRuntime['adapters'][string]> = {};
  for (const partition of input.partitions) {
    const { key, site } = dayeeSource(input, partition);
    adapters[key] = (registry) => {
      registry.register(
        createDayeeAdapter(
          { slug: input.slug, name: input.name },
          partition.channel,
          site,
          key,
          true,
        ),
      );
    };
  }
  return { member, adapters };
}
