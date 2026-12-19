import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import type { CompanySourceMember } from '../../catalog/industry-package.js';
import { beisenSource } from '../../catalog/definitions/beisen.js';
import { createBeisenManufacturingAdapter } from './adapter.js';

/** 根据纯目录中的分类与真实门户构建注册项，避免另行维护租户地址和来源键。 */
export function createBeisenCompanyRuntime(member: CompanySourceMember): CompanySourceRuntime {
  if (member.protocol?.kind !== 'beisen')
    throw new TypeError(`Expected Beisen protocol: ${member.key}`);
  // 1、校验直接传入的协议声明，避免同一栏目后出现的门户覆盖前一项。
  const portals = new Map(member.protocol.portals.map((portal) => [portal.channel, portal]));
  const { direction } = member.protocol;
  if (portals.size !== member.protocol.portals.length)
    throw new TypeError(`Duplicate Beisen channel: ${member.key}`);
  // 2、只为与目录身份和网址一致的栏目注册。未开放的展示渠道不需要协议参数。
  const adapters: Record<string, CompanySourceRuntime['adapters'][string]> = {};
  for (const { company, channel, sources } of member.catalog) {
    if (!sources.length) continue;
    const portal = portals.get(channel.type);
    const [source] = sources;
    if (!portal || !source || sources.length !== 1)
      throw new TypeError(`Invalid Beisen channel: ${member.key}.${channel.type}`);
    const { id, adapterKey, baseUrl } = beisenSource(member.key, portal);
    if (source.id !== id || source.adapterKey !== adapterKey || source.baseUrl !== baseUrl)
      throw new TypeError(`Beisen portal mismatch: ${adapterKey}`);
    portals.delete(channel.type);
    adapters[adapterKey] = (registry) => {
      registry.register(
        createBeisenManufacturingAdapter(
          { slug: company.slug, name: company.name },
          portal.host,
          portal.channel,
          { sourceKey: adapterKey, portal, ...(direction ? { direction } : {}) },
        ),
      );
    };
  }
  if (portals.size) throw new TypeError(`Undeclared Beisen portal: ${member.key}`);
  return { member, adapters };
}
