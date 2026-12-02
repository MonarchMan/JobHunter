import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createBeisenManufacturingAdapter } from './adapter.js';
import type { BeisenCompanyMember } from '../../catalog/definitions/beisen.js';

/** 根据纯目录中的分类与真实门户构建注册项，避免另行维护租户地址和来源键。 */
export function createBeisenCompanyRuntime(member: BeisenCompanyMember): CompanySourceRuntime {
  const adapters: Record<string, CompanySourceRuntime['adapters'][string]> = {};
  for (const portal of member.portals) {
    const key = `${member.key}.${portal.channel}`;
    adapters[key] = (registry) => {
      registry.register(
        createBeisenManufacturingAdapter(
          { slug: member.key, name: member.company.name },
          portal.host,
          portal.channel,
          key,
          portal,
        ),
      );
    };
  }
  return { member, adapters };
}
