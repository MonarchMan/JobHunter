import type { FirstPartySourceChannelSeed, SourceChannel } from '../types.js';

/** 目录固定显示三种逻辑渠道；未核实独立入口的渠道只展示官网情况。 */
export function completeCompanyChannels(
  company: FirstPartySourceChannelSeed['company'],
  id: number,
  catalog: readonly FirstPartySourceChannelSeed[],
): FirstPartySourceChannelSeed[] {
  const labels = { intern: '实习招聘', campus: '校园招聘', social: '社会招聘' };
  const types = ['intern', 'campus', 'social'] as const satisfies readonly SourceChannel[];
  const mixed = catalog.find((entry) =>
    entry.sources.some((source) => source.recruitmentType === 'mixed'),
  );
  return types.map((type, index) => {
    const existing = catalog.find((entry) => entry.channel.type === type);
    if (existing) return existing;
    return {
      company,
      channel: {
        id: `018f0000-0000-7000-8200-${String(id * 100 + index + 1).padStart(12, '0')}`,
        slug: `${company.slug}-${type}`,
        type,
        enabledByDefault: false,
        supportNote: mixed
          ? `官网共用职位列表，通过${labels[mixed.channel.type]}入口同步。`
          : `官网暂未确认独立的${labels[type]}职位列表。`,
      },
      sources: [],
    };
  });
}
