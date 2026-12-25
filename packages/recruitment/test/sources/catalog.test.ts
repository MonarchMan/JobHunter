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

// 历史首批身份按固定 ID 验证；物理枚举现在按公司渠道分组。
const originalSources = [
  '018f0000-0000-7000-8000-000000000201',
  '018f0000-0000-7000-8000-000000000202',
  '018f0000-0000-7000-8000-000000000211',
  '018f0000-0000-7000-8000-000000000203',
  '018f0000-0000-7000-8000-000000000204',
  '018f0000-0000-7000-8000-000000000213',
  '018f0000-0000-7000-8000-000000000205',
  '018f0000-0000-7000-8000-000000000206',
  '018f0000-0000-7000-8000-000000000212',
  '018f0000-0000-7000-8000-000000000207',
  '018f0000-0000-7000-8000-000000000208',
  '018f0000-0000-7000-8000-000000000209',
  '018f0000-0000-7000-8000-000000000210',
].map((id) => {
  const record = firstPartyPhysicalSourceCatalog.find((value) => value.source.id === id);
  if (!record) throw new Error('Missing original source: ' + id);
  return record;
});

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
      expect(defaults.pageSize, key).toBe(options.defaultValue);
      expect(withOfficialSyncPageSize(key, source.config, options.max + 1), key).toEqual(defaults);
      if (source.supportStatus === 'blocked') continue;
      for (const size of [1, options.max]) {
        const config = withOfficialSyncPageSize(key, source.config, size);
        expect(registry.resolve(key, config).config, key).toMatchObject({ pageSize: size });
      }
    }
  });

  it('preserves original source identities while canonicalizing channel slugs', () => {
    expect(
      originalSources.map((record) => ({
        companyId: record.company.id,
        sourceId: record.source.id,
        sourceSlug: record.source.slug,
        adapterKey: record.source.adapterKey,
        enabled: record.source.enabledByDefault,
      })),
    ).toEqual([
      {
        companyId: '018f0000-0000-7000-8000-000000000101',
        sourceId: '018f0000-0000-7000-8000-000000000201',
        sourceSlug: 'tencent-social',
        adapterKey: 'tencent.social',
        enabled: true,
      },
      {
        companyId: '018f0000-0000-7000-8000-000000000102',
        sourceId: '018f0000-0000-7000-8000-000000000202',
        sourceSlug: 'alibaba-campus',
        adapterKey: 'alibaba.campus',
        enabled: true,
      },
      {
        companyId: '018f0000-0000-7000-8000-000000000101',
        sourceId: '018f0000-0000-7000-8000-000000000211',
        sourceSlug: 'tencent-intern',
        adapterKey: 'tencent.intern',
        enabled: true,
      },
      {
        companyId: '018f0000-0000-7000-8000-000000000103',
        sourceId: '018f0000-0000-7000-8000-000000000203',
        sourceSlug: 'baidu-campus',
        adapterKey: 'baidu.campus',
        enabled: true,
      },
      {
        companyId: '018f0000-0000-7000-8000-000000000104',
        sourceId: '018f0000-0000-7000-8000-000000000204',
        sourceSlug: 'bytedance-social',
        adapterKey: 'bytedance.social',
        enabled: true,
      },
      {
        companyId: '018f0000-0000-7000-8000-000000000104',
        sourceId: '018f0000-0000-7000-8000-000000000213',
        sourceSlug: 'bytedance-campus',
        adapterKey: 'bytedance.campus',
        enabled: true,
      },
      {
        companyId: '018f0000-0000-7000-8000-000000000105',
        sourceId: '018f0000-0000-7000-8000-000000000205',
        sourceSlug: 'pinduoduo-intern',
        adapterKey: 'pinduoduo.intern',
        enabled: true,
      },
      {
        companyId: '018f0000-0000-7000-8000-000000000106',
        sourceId: '018f0000-0000-7000-8000-000000000206',
        sourceSlug: 'meituan-social',
        adapterKey: 'meituan.social',
        enabled: true,
      },
      {
        companyId: '018f0000-0000-7000-8000-000000000106',
        sourceId: '018f0000-0000-7000-8000-000000000212',
        sourceSlug: 'meituan-intern',
        adapterKey: 'meituan.intern',
        enabled: true,
      },
      {
        companyId: '018f0000-0000-7000-8000-000000000107',
        sourceId: '018f0000-0000-7000-8000-000000000207',
        sourceSlug: 'dewu-campus',
        adapterKey: 'dewu.campus',
        enabled: true,
      },
      {
        companyId: '018f0000-0000-7000-8000-000000000108',
        sourceId: '018f0000-0000-7000-8000-000000000208',
        sourceSlug: 'xiaohongshu-campus',
        adapterKey: 'xiaohongshu.campus',
        enabled: true,
      },
      {
        companyId: '018f0000-0000-7000-8000-000000000109',
        sourceId: '018f0000-0000-7000-8000-000000000209',
        sourceSlug: 'jd-intern',
        adapterKey: 'jd.intern',
        enabled: true,
      },
      {
        companyId: '018f0000-0000-7000-8000-000000000110',
        sourceId: '018f0000-0000-7000-8000-000000000210',
        sourceSlug: 'huawei-intern',
        adapterKey: 'huawei.intern',
        enabled: true,
      },
    ]);
    expect(originalSources.map((record) => record.source.config)).toEqual([
      { pageSize: 100 },
      { pageSize: 100 },
      { pageSize: 100 },
      { pageSize: 20 },
      { pageSize: 100 },
      { pageSize: 100 },
      { pageSize: 10 },
      { pageSize: 100 },
      { pageSize: 100 },
      { pageSize: 100 },
      { pageSize: 100 },
      { pageSize: 100 },
      { pageSize: 100 },
    ]);
  });

  it('为候选官网来源生成统一页长，保留未纳入来源的容量', () => {
    const pageSizes = new Map(
      firstPartyPhysicalSourceCatalog.flatMap(({ source }) => {
        const config = withOfficialSyncPageSize(source.adapterKey, {});
        return config.pageSize === undefined
          ? []
          : [[source.adapterKey, source.config.pageSize] as const];
      }),
    );
    expect(pageSizes.size).toBe(65);
    for (const key of ['didi.intern', 'didi.campus', 'didi.campus.elite']) {
      expect(pageSizes.get(key)).toBe(50);
    }
    for (const [key, size] of pageSizes) {
      if (key.startsWith('didi.') && key !== 'didi.social') continue;
      if (key.startsWith('pinduoduo.')) expect(size).toBe(10);
      else expect(size).toBe(key.startsWith('baidu.') ? 20 : 100);
    }
    for (const key of ['meituan.intern', 'dewu.intern', 'dewu.campus']) {
      expect(pageSizes.get(key)).toBe(100);
    }
    expect(pageSizes.has('pinduoduo.social')).toBe(false);
    expect(pageSizes.has('qihoo360.social')).toBe(false);
  });

  it('defines exactly three logical channels for every company with variable physical sources', () => {
    // 首批四行业陆续扩充消费电子、汽车和制造企业。具身智能和游戏各复用一家原有企业。
    const companyCount = 42 + 5 + 24 + 41 + (15 + 14) + (10 + 10) + (14 + 13 + 12);
    expect(firstPartySourceCatalog).toHaveLength(companyCount * 3);
    expect(new Set(firstPartySourceCatalog.map((record) => record.company.slug)).size).toBe(
      companyCount,
    );
    expect(new Set(firstPartySourceCatalog.map((record) => record.channel.slug)).size).toBe(
      companyCount * 3,
    );
    expect(new Set(firstPartySourceCatalog.map((record) => record.company.id)).size).toBe(
      companyCount,
    );
    expect(new Set(firstPartySourceCatalog.map((record) => record.channel.id)).size).toBe(
      companyCount * 3,
    );
    const channelsByCompany = new Map<string, Set<string>>();
    for (const record of firstPartySourceCatalog) {
      const channels = channelsByCompany.get(record.company.slug) ?? new Set<string>();
      channels.add(record.channel.type);
      channelsByCompany.set(record.company.slug, channels);
      expect(record.channel.slug).toBe(`${record.company.slug}-${record.channel.type}`);
    }
    for (const channels of channelsByCompany.values()) {
      expect([...channels].sort()).toEqual(['campus', 'intern', 'social']);
    }
    // 按公司统计默认可用的物理入口，同一渠道可以有多个独立分区。
    const counts = new Map<string, number>();
    for (const { company, source } of firstPartyPhysicalSourceCatalog) {
      if (company.industry === '互联网/科技' && source.enabledByDefault)
        counts.set(company.slug, (counts.get(company.slug) ?? 0) + 1);
    }
    expect(Object.fromEntries(counts)).toEqual({
      tencent: 3,
      alibaba: 3,
      baidu: 3,
      bytedance: 3,
      pinduoduo: 2,
      meituan: 3,
      dewu: 3,
      xiaohongshu: 3,
      jd: 3,
      huawei: 3,
      xiaomi: 3,
      vivo: 3,
      oppo: 3,
      qihoo360: 3,
      netease: 5,
      bilibili: 3,
      kuaishou: 4,
      didi: 3,
      ctrip: 3,
      mihoyo: 3,
      honor: 4,
      lenovo: 4,
      transsion: 3,
    });
    for (const record of firstPartyPhysicalSourceCatalog) {
      expect(record.source.enabledByDefault).toBe(record.source.supportStatus === 'supported');
      expect(['http:', 'https:']).toContain(new URL(record.source.baseUrl).protocol);
    }
    expect(new Set(firstPartyPhysicalSourceCatalog.map((record) => record.source.id)).size).toBe(
      firstPartyPhysicalSourceCatalog.length,
    );
    const tencentCampus = firstPartySourceCatalog.find(
      (record) => record.channel.slug === 'tencent-campus',
    );
    expect(tencentCampus?.channel.enabledByDefault).toBe(false);
    expect(tencentCampus?.sources.map((source) => source.adapterKey)).toEqual(['tencent.campus']);
    const neteaseCampus = firstPartySourceCatalog.find(
      (record) => record.company.slug === 'netease' && record.channel.type === 'campus',
    );
    expect(neteaseCampus?.sources.map((source) => source.slug)).toEqual([
      'netease-campus-internet',
      'netease-campus-games',
      'netease-campus-leihuo',
    ]);
  });

  it('registers adapters for configured sources while enablement remains gate-controlled', () => {
    const registry = new AdapterRegistry();
    registerFirstPartyAdapters(registry);
    expect(registry.keys()).toEqual(
      firstPartyPhysicalSourceCatalog
        .filter((record) => record.source.supportStatus !== 'blocked')
        .map((record) => record.source.adapterKey)
        .sort(),
    );
    for (const record of firstPartyPhysicalSourceCatalog.filter(
      (candidate) => candidate.source.supportStatus !== 'blocked',
    )) {
      const resolved = registry.resolve(record.source.adapterKey, record.source.config);
      expect(resolved.metadata.recruitmentType, record.source.adapterKey).toBe(
        record.source.recruitmentType,
      );
    }
  });

  it('only registers verified wave-two physical sources, without placeholders (SWT-006)', () => {
    const targets = new Set(['kuaishou', 'bilibili', 'didi', 'ctrip', 'mihoyo']);
    const channels = firstPartySourceCatalog.filter((record) => targets.has(record.company.slug));
    expect(channels).toHaveLength(15);
    for (const record of channels) {
      if (
        record.company.slug === 'ctrip' ||
        record.company.slug === 'mihoyo' ||
        (record.company.slug === 'bilibili' && record.channel.type !== 'social')
      ) {
        expect(record.sources).toHaveLength(1);
        expect(record.sources[0]).toMatchObject({
          adapterKey: `${record.company.slug}.${record.channel.type}`,
          supportStatus: 'supported',
          coverageRole: 'required',
          enabledByDefault: true,
        });
        expect(record.channel.enabledByDefault).toBe(record.channel.type === 'intern');
        continue;
      }
      if (record.company.slug === 'kuaishou') {
        expect(record.sources).toHaveLength(record.channel.type === 'intern' ? 2 : 1);
        expect(
          record.sources.every(
            (source) => source.supportStatus === 'supported' && source.coverageRole === 'required',
          ),
        ).toBe(true);
        expect(record.channel.enabledByDefault).toBe(record.channel.type === 'intern');
        continue;
      }
      if (record.company.slug === 'didi') {
        expect(record.sources).toHaveLength(record.channel.type === 'campus' ? 2 : 1);
        for (const source of record.sources) {
          expect(source.coverageRole).toBe(
            source.adapterKey === 'didi.campus.elite' ? 'supplemental' : 'required',
          );
          expect(source.supportStatus).toBe(
            source.adapterKey === 'didi.campus.elite' ? 'experimental' : 'supported',
          );
        }
        continue;
      }
      if (record.channel.slug === 'bilibili-social') {
        expect(record.sources).toHaveLength(1);
        expect(record.sources[0]).toMatchObject({
          id: '018f0000-0000-7000-8000-000000000249',
          adapterKey: 'bilibili.social',
          supportStatus: 'supported',
          enabledByDefault: true,
          config: { pageSize: 100 },
        });
        continue;
      }
      expect(record.sources).toEqual([]);
      expect(record.channel.enabledByDefault).toBe(false);
      expect(record.channel.supportNote).toBeTruthy();
    }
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

  it('enables only new sources that passed their online support gate', () => {
    const newAdapterKeys = new Set([
      'xiaomi.intern',
      'vivo.social',
      'oppo.intern',
      'qihoo360.social',
      'netease.social',
    ]);
    expect(
      firstPartyPhysicalSourceCatalog
        .filter((record) => newAdapterKeys.has(record.source.adapterKey))
        .map((record) => [
          record.source.adapterKey,
          record.source.supportStatus,
          record.source.enabledByDefault,
        ]),
    ).toEqual([
      ['xiaomi.intern', 'supported', true],
      ['vivo.social', 'supported', true],
      ['oppo.intern', 'supported', true],
      ['qihoo360.social', 'supported', true],
      ['netease.social', 'supported', true],
    ]);
  });

  it('uses the campus entry for JD and Xiaohongshu campus sources', () => {
    expect(
      firstPartyPhysicalSourceCatalog
        .filter((record) => ['jd.campus', 'xiaohongshu.campus'].includes(record.source.adapterKey))
        .map((record) => [record.source.adapterKey, record.source.baseUrl]),
    ).toEqual([
      ['xiaohongshu.campus', 'https://job.xiaohongshu.com/campus/position'],
      ['jd.campus', 'https://campus.jd.com/#/jobs'],
    ]);
  });
});
