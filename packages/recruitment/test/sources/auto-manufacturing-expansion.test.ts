import { describe, expect, it } from 'vitest';
import { composePluginMedia } from '../../src/extensions/media.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { firstPartyIndustryPackages } from '../../src/sources/catalog/industry-packages.js';

// 以官网核对的招聘主体及分区为独立预期。空渠道保留位置，不能自动按其他渠道调度。
const auto = 'smart-auto';
const manufacturing = 'smart-manufacturing';
const matrix = [
  [auto, 811, 'ponyai', '小马智行', [1, 1, 1]],
  [auto, 812, 'weride', '文远知行', [2, 1, 1]],
  [auto, 813, 'zyt', '卓驭科技', [1, 1, 1]],
  [auto, 814, 'desaysv', '德赛西威', [1, 1, 1]],
  [auto, 815, 'hesai', '禾赛科技', [2, 1, 1]],
  [auto, 816, 'leapmotor', '零跑汽车', [1, 1, 1]],
  [manufacturing, 817, 'dreame', '追觅科技', [1, 1, 1]],
  [manufacturing, 818, 'bambulab', '拓竹科技', [2, 1, 1]],
  [manufacturing, 819, 'anker', '安克创新', [2, 1, 1]],
  [manufacturing, 820, 'ecovacs', '科沃斯', [0, 1, 1]],
  [manufacturing, 821, 'mammotion', '库犸科技', [2, 1, 1]],
  [manufacturing, 822, 'fscut', '柏楚电子', [1, 1, 1]],
  [auto, 823, 'geely', '吉利汽车', [1, 1, 1]],
  [auto, 824, 'zeekr', '极氪', [0, 0, 1]],
  [auto, 825, 'blacksesame', '黑芝麻智能', [1, 1, 1]],
  [auto, 826, 'robosense', '速腾聚创', [2, 2, 1]],
  [auto, 827, 'zeron', '零一汽车', [2, 1, 1]],
  [auto, 828, 'hirain', '经纬恒润', [1, 1, 1]],
  [manufacturing, 829, 'jaka', '节卡机器人', [0, 1, 1]],
  [manufacturing, 830, 'opt', '奥普特', [0, 1, 2]],
  [manufacturing, 831, 'supcon', '中控技术', [1, 1, 1]],
  [manufacturing, 832, 'mechmind', '梅卡曼德', [1, 1, 1]],
  [manufacturing, 833, 'efort', '埃夫特', [1, 1, 1]],
  [manufacturing, 834, 'sany', '三一集团', [1, 1, 1]],
] as const;

describe('智能汽车与智能制造扩充（AME-001..004）', () => {
  it.each([auto, manufacturing])('%s 独立装配所有已验收分区及本地公司图标', (industry) => {
    const packs = firstPartyIndustryPackages.filter((pack) => pack.key === industry);
    const runtime = createFirstPartySourceComposition(packs);
    const { companyLogos } = composePluginMedia(packs);
    const expected = matrix.filter(([key]) => key === industry);
    const originalCount = industry === auto ? 6 : 8;
    expect(runtime.catalog).toHaveLength((originalCount + expected.length) * 3);
    for (const [, id, slug, name, counts] of expected) {
      const entries = runtime.catalog.filter(({ company }) => company.slug === slug);
      expect(entries.map((entry) => entry.channel.type)).toEqual(['intern', 'campus', 'social']);
      expect(
        entries.map((entry) => entry.sources.length),
        name,
      ).toEqual(counts);
      expect(companyLogos[name]).toBe('/plugin-media/company.' + slug);
      for (const { company, channel, sources } of entries) {
        expect(company.id).toBe('018f0000-0000-7000-8000-000000000' + String(id));
        expect(company.name).toBe(name);
        expect(channel.enabledByDefault, channel.slug).toBe(sources.length > 0);
        for (const source of sources) {
          expect(source.supportStatus, source.adapterKey).toBe('supported');
          expect(source.enabledByDefault).toBe(true);
          expect(
            runtime.registry.resolve(source.adapterKey, source.config).metadata.company.slug,
          ).toBe(slug);
        }
      }
    }
  });
});
