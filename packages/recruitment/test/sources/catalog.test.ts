import { AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it } from 'vitest';
import {
  officialPageSizeOptions,
  withOfficialSyncPageSize,
} from '../../src/sources/catalog/official-page-size.js';
import {
  firstPartyPhysicalSourceCatalog,
  firstPartySourceCatalog,
  registerFirstPartyAdapters,
} from '../../src/sources/index.js';

const idPrefix = '018f0000-0000-7000-8000-000000000';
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

describe('first-party source catalog', () => {
  it('可调页长的上下限均通过已注册协议校验，固定协议拒绝覆盖', () => {
    const registry = new AdapterRegistry();
    registerFirstPartyAdapters(registry);
    for (const { source } of firstPartyPhysicalSourceCatalog) {
      const key = source.adapterKey;
      const options = officialPageSizeOptions(key);
      const defaults = withOfficialSyncPageSize(key, source.config);
      if (!options) {
        expect(withOfficialSyncPageSize(key, source.config, 7), key).toEqual(defaults);
        continue;
      }
      const capacity = ['didi.intern', 'didi.campus', 'didi.campus.elite'].includes(key)
        ? 50
        : key.startsWith('pinduoduo.')
          ? 10
          : key.startsWith('baidu.')
            ? 20
            : 100;
      expect(source.config.pageSize, key).toBe(capacity);
      expect(defaults.pageSize, key).toBe(options.defaultValue);
      expect(withOfficialSyncPageSize(key, source.config, options.max + 1), key).toEqual(defaults);
      if (source.supportStatus === 'blocked') continue;
      for (const size of [1, options.max]) {
        const config = withOfficialSyncPageSize(key, source.config, size);
        expect(registry.resolve(key, config).config, key).toMatchObject({ pageSize: size });
      }
    }
  });

  it('每家公司保留三个独立渠道和唯一的物理入口', () => {
    const companies = Map.groupBy(firstPartySourceCatalog, ({ company }) => company.id);
    expect(companies.size).toBe(200);
    expect(new Set(firstPartySourceCatalog.map(({ company }) => company.slug)).size).toBe(
      companies.size,
    );
    expect(new Set(firstPartySourceCatalog.map(({ channel }) => channel.id)).size).toBe(
      companies.size * 3,
    );
    expect(new Set(firstPartyPhysicalSourceCatalog.map(({ source }) => source.id)).size).toBe(
      firstPartyPhysicalSourceCatalog.length,
    );
    for (const entries of companies.values()) {
      expect(entries.map(({ channel }) => channel.type).sort()).toEqual([
        'campus',
        'intern',
        'social',
      ]);
      for (const { company, channel, sources } of entries) {
        expect(channel.slug).toBe(company.slug + '-' + channel.type);
        if (!sources.length) expect(channel.supportNote, channel.slug).toBeTruthy();
        for (const source of sources) {
          expect(source.enabledByDefault, source.adapterKey).toBe(
            source.supportStatus === 'supported',
          );
          expect(['http:', 'https:']).toContain(new URL(source.baseUrl).protocol);
        }
      }
    }
  });

  it.each(matrix)('%s 编号 %i 保留企业身份及官网独立分区', (industry, id, slug, name, counts) => {
    const rows = firstPartySourceCatalog.filter(({ company }) => company.slug === slug);
    expect(rows[0]?.company).toMatchObject({
      id: idPrefix + String(id),
      name,
      industry: industry === auto ? '智能汽车' : '智能制造',
    });
    expect(rows.map(({ sources }) => sources.length)).toEqual(counts);
  });

  it('keeps verified social categories including the user-confirmed Unitree portal', () => {
    const socialSources = firstPartyPhysicalSourceCatalog.filter(
      (record) => record.channel.type === 'social',
    );
    const initialIndustries = new Set(['互联网/科技', '智能汽车', '智能制造', '半导体']);
    expect(
      socialSources.filter(({ company }) => initialIndustries.has(company.industry ?? '')),
    ).toHaveLength(72);
    for (const record of socialSources) {
      if (record.company.industry === '新能源')
        expect(['social', 'mixed']).toContain(record.source.recruitmentType);
      else expect(record.source.recruitmentType).toBe('social');
    }
  });
});
