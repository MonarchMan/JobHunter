import type { FirstPartySourceChannelSeed, SourceChannel } from '../types.js';
import type { ChannelLinks } from '../channel-link.js';
import { channelIdentity } from './identity.js';

/** 人工入口可以挂在没有物理来源的逻辑渠道上。 */
export type CompanyChannelLinks = Readonly<Partial<Record<SourceChannel, ChannelLinks>>>;

/** 目录固定显示三种逻辑渠道；未核实独立入口的渠道只展示官网情况。 */
export function completeCompanyChannels(
  company: FirstPartySourceChannelSeed['company'],
  id: number,
  catalog: readonly FirstPartySourceChannelSeed[],
  links: CompanyChannelLinks = {},
): FirstPartySourceChannelSeed[] {
  const labels = { intern: '实习招聘', campus: '校园招聘', social: '社会招聘' };
  const types = ['intern', 'campus', 'social'] as const satisfies readonly SourceChannel[];
  // 1、每个逻辑渠道只声明一次；多入口需放在该渠道的 sources 下并各有独立身份。
  const byChannel = new Map<SourceChannel, FirstPartySourceChannelSeed>();
  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const entry of catalog) {
    const type = entry.channel.type;
    if (byChannel.has(type)) throw new TypeError(`Duplicate channel: ${company.slug}.${type}`);
    byChannel.set(type, entry);
    for (const source of entry.sources) {
      if (ids.has(source.id)) throw new TypeError(`Duplicate source ID: ${source.id}`);
      if (keys.has(source.adapterKey))
        throw new TypeError(`Duplicate adapter key: ${source.adapterKey}`);
      ids.add(source.id);
      keys.add(source.adapterKey);
    }
  }
  // 2、未声明的渠道只补展示信息，不补充物理来源。
  const mixed = catalog.find((entry) =>
    entry.sources.some((source) => source.recruitmentType === 'mixed'),
  );
  return types.map((type) => {
    const existing = byChannel.get(type);
    const displayLinks = links[type];
    if (existing)
      return displayLinks
        ? { ...existing, channel: { ...existing.channel, links: displayLinks } }
        : existing;
    return {
      company,
      channel: {
        ...channelIdentity(id, company.slug, type),
        ...(displayLinks ? { links: displayLinks } : {}),
        enabledByDefault: false,
        supportNote: mixed
          ? `官网共用职位列表，通过${labels[mixed.channel.type]}入口同步。`
          : `官网暂未确认独立的${labels[type]}职位列表。`,
      },
      sources: [],
    };
  });
}
