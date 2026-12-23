import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { describe, expect, it } from 'vitest';
import {
  composeIndustryCatalog,
  physicalSourceCatalog,
} from '../../src/sources/catalog/industry-package.js';
import {
  firstPartyIndustryPackages,
  firstPartySourceCatalog,
  resolveIndustryDirectory,
} from '../../src/sources/catalog/industry-packages.js';
import { isChannelLink } from '../../src/sources/catalog/channel-link.js';
import { internetTechnologyIndustryPackage } from '../../src/sources/catalog/industries/internet-technology.js';
import { composeSourceRuntime } from '../../src/sources/catalog/runtime.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { fixtureIndustry, overlappingIndustries } from '../fixtures/industry-packages.js';
import { composePluginMedia } from '../../src/extensions/media.js';
import { createProtocolRuntime } from '../../src/sources/catalog/protocol-runtime.js';
import * as customRuntimes from '../../src/sources/catalog/custom-runtimes.js';
import { companySourceMember as pine } from '../../src/sources/companies/pine/catalog.js';
import { companySourceMember as qingtao } from '../../src/sources/companies/qingtao/catalog.js';
import { companySourceMember as cosmx } from '../../src/sources/companies/cosmx/catalog.js';
import { companySourceMember as atl } from '../../src/sources/companies/atl/catalog.js';

/** 固定键序后比较互联网行业完整目录，包含 ID、配置、默认启停和限流。 */
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, stable(item)]),
    );
  return value;
}

describe('compiled industry plugins', () => {
  it('内置纯目录只合并一次，运行时的归属、限流和适配器注册表独立', () => {
    const first = createFirstPartySourceComposition();
    const second = createFirstPartySourceComposition([...firstPartyIndustryPackages]);
    expect(resolveIndustryDirectory().catalog).toBe(firstPartySourceCatalog);
    expect(first.catalog).toBe(firstPartySourceCatalog);
    expect(second.catalog).toBe(first.catalog);
    expect(second.jobDirections).toBe(first.jobDirections);
    expect(Object.isFrozen(firstPartyIndustryPackages)).toBe(true);
    expect(Object.isFrozen(first.catalog[0]?.sources[0]?.config)).toBe(true);
    expect(Object.isFrozen(first.jobDirections[0]?.aliases)).toBe(true);
    expect(second.companyIdsByIndustry).not.toBe(first.companyIdsByIndustry);
    expect(second.rateLimits).not.toBe(first.rateLimits);
    expect(second.registry).not.toBe(first.registry);

    const extra = composeSourceRuntime([fixtureIndustry('isolated', 83)]);
    first.registry.register(extra.registry.resolve('isolated.intern', {}).adapter);
    expect(first.registry.keys()).toContain('isolated.intern');
    expect(second.registry.keys()).not.toContain('isolated.intern');
  });

  it('同名替换不能借用内置校验结果，子集与空清单不污染后续宿主', () => {
    const changed = firstPartyIndustryPackages.map((pack, index) =>
      index === 0 ? { ...pack, industry: '' } : pack,
    );
    expect(() => resolveIndustryDirectory(changed)).toThrow(/Empty industry name/);
    expect(() => createFirstPartySourceComposition(changed)).toThrow(/Empty industry name/);
    expect(resolveIndustryDirectory([]).catalog).toEqual([]);
    expect(resolveIndustryDirectory([internetTechnologyIndustryPackage]).catalog).toEqual(
      composeIndustryCatalog([internetTechnologyIndustryPackage]),
    );
    expect(resolveIndustryDirectory().catalog).toHaveLength(600);
  });

  it('标准协议从纯目录独立装配，保留企业分区、身份、配置和请求频率', () => {
    const companies = firstPartyIndustryPackages.flatMap((pack) =>
      pack.companies.filter((member) => member.protocol),
    );
    const counts = new Map<string, number>();
    for (const member of companies) {
      const kind = member.protocol?.kind;
      if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    expect(Object.fromEntries(counts)).toEqual({
      beisen: 50,
      dayee: 18,
      feishu: 45,
      moka: 3,
      'moka-card': 13,
      xym: 2,
    });
    const manifest = { ...internetTechnologyIndustryPackage, companies };
    const standard = createFirstPartySourceComposition([manifest]);
    expect(standard.registry.keys()).toHaveLength(338);
    expect(standard.registry.resolve('pine.intern', {}).metadata.canonicalEntryUrl).toBe(
      'https://vb4gv9levr.jobs.feishu.cn/690551/position/list',
    );
    expect(standard.registry.resolve('atl.intern', {}).metadata.canonicalEntryUrl).toContain(
      'orgCode=0%2F9',
    );
  });

  it('已核实的标准门户和专用实现保留各自的职类查询与列表分类范围', () => {
    const { registry } = createFirstPartySourceComposition();
    // 按企业核实的清单独立于协议参数，避免只测试配置回读。
    const verified = [
      'estun',
      'cosmx',
      'ronbay',
      'btrchina',
      'highstar',
      'highpowertech',
      'gotion',
      'svolt',
      'atl',
      'changhong-energy',
      'cngr',
      'eve',
      'fegroup',
      'goodwe',
      'horizon',
      'huayou',
      'unisoc',
      'honor',
      'transsion',
      'roborock',
    ];
    for (const slug of verified) {
      const keys = registry.keys().filter((key) => key.startsWith(`${slug}.`));
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) {
        const { adapter } = registry.resolve(key, {});
        expect(adapter.categoryId, key).toBeTypeOf('function');
        expect(Boolean(adapter.listFamily), key).toBe(
          ['atl.intern', 'fegroup.intern', 'horizon.intern', 'unisoc.intern'].includes(key),
        );
      }
    }
    for (const channel of ['intern', 'campus', 'social']) {
      const key = `unitree.${channel}.beisen`;
      expect(registry.resolve(key, {}).adapter.categoryId, key).toBeTypeOf('function');
    }
    const row = { job_category: { id: '1' }, job_function: { id: '2' } };
    for (const key of [
      'huahong.campus',
      'amec.social',
      'cambricon.social',
      'cambricon.campus',
      'hirain.campus',
      'hirain.social',
      'robosense.intern.talent',
    ])
      expect(registry.resolve(key, {}).adapter.categoryId, key).toBeTypeOf('function');
    for (const key of ['weride.social', 'robosense.intern', 'robosense.social'])
      expect(registry.resolve(key, {}).adapter.categoryId, key).toBeUndefined();
    const fields = {
      ClassificationOne: '社招项目',
      ClassificationTwo: '设计类',
      Classification4: '研发类',
    };
    expect(registry.resolve('vivo.campus', {}).adapter.categoryId?.(fields)).toBe('设计类');
    expect(registry.resolve('sunwoda.campus', {}).adapter.categoryId?.(fields)).toBe('研发类');
    expect(registry.resolve('farasis.campus', {}).adapter.categoryId?.(fields)).toBe('研发类');
    for (const key of ['boke.social', 'minimax.intern.social', 'hesai.social'])
      expect(registry.resolve(key, {}).adapter.categoryId?.(row), key).toBe('1');
    for (const key of ['boke.campus', 'boke.intern', 'desaysv.social'])
      expect(registry.resolve(key, {}).adapter.categoryId?.(row), key).toBe('2');
    for (const key of ['ampace.campus', 'wooduan.campus', 'qihoo360.intern', 'vivo.campus'])
      expect(registry.resolve(key, {}).adapter.categoryId, key).toBeTypeOf('function');
    for (const key of ['ampace.intern', 'wooduan.social', 'minimax.intern', 'sunwoda.social'])
      expect(registry.resolve(key, {}).adapter.categoryId, key).toBeUndefined();
    for (const slug of ['xpeng', 'momenta', 'nio', 'dewu', 'ecoflow']) {
      const keys = registry.keys().filter((key) => key.startsWith(`${slug}.`));
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys)
        expect(registry.resolve(key, {}).adapter.categoryId?.(row), key).toBe(
          ['xpeng.intern', 'xpeng.campus', 'momenta.intern', 'momenta.social'].includes(key)
            ? '1'
            : '2',
        );
    }
  });

  it('同一物理来源跨行业复用时拒绝相互冲突的职类查询声明', () => {
    if (pine.protocol?.kind !== 'feishu' || atl.protocol?.kind !== 'dayee')
      throw new Error('缺少测试企业协议');
    const intern = atl.protocol.sites['atl.intern'];
    if (!intern) throw new Error('缺少大易实习入口');
    const { summaryFamily, ...withoutSummary } = intern;
    expect(summaryFamily).toBe('postTypeName');
    for (const [member, protocol] of [
      [pine, { ...pine.protocol, direction: 'category' }],
      [cosmx, { kind: 'beisen', portals: cosmx.protocol.portals }],
      [atl, { ...atl.protocol, sites: { ...atl.protocol.sites, 'atl.intern': withoutSummary } }],
    ] as const) {
      const first = { ...internetTechnologyIndustryPackage, companies: [member] };
      const second = { ...first, key: 'second', companies: [{ ...member, protocol }] };
      expect(() => composeIndustryCatalog([first, second])).toThrow(/source protocol/);
    }
  });

  it('首方行业只需选择清单，空集合、人工入口和共享来源均不扩大执行范围', () => {
    const empty = createFirstPartySourceComposition([]);
    expect(empty.registry.keys()).toEqual([]);
    expect(empty.catalog).toEqual([]);
    expect(empty.rateLimits.size).toBe(0);
    const fintech = firstPartyIndustryPackages.find((pack) => pack.key === 'fintech');
    if (!fintech) throw new Error('缺少金融科技插件');
    const single = createFirstPartySourceComposition([fintech]);
    expect(single.registry.keys()).toHaveLength(20);
    expect(single.catalog.filter((entry) => entry.company.slug === 'lianlian')).toHaveLength(3);
    expect(single.registry.keys().some((key) => key.startsWith('lianlian.'))).toBe(false);

    const reversed = createFirstPartySourceComposition(firstPartyIndustryPackages.toReversed());
    expect(reversed.registry.keys()).toHaveLength(527);
    expect(reversed.catalog).toHaveLength(600);
    expect(reversed.rateLimits.size).toBe(529);
    expect(reversed.catalog).toEqual(firstPartySourceCatalog);
    expect(reversed.registry.keys().filter((key) => key.startsWith('unitree.'))).toHaveLength(4);
    expect(reversed.registry.keys().filter((key) => key.startsWith('mihoyo.'))).toHaveLength(3);
  });

  it('专用实现按行业裁剪到单个物理来源，组合顺序不改变共享实现和范围', () => {
    const manifests = overlappingIndustries().map(({ manifest }) => structuredClone(manifest));
    const [first] = manifests;
    if (!first) throw new Error('缺少共享企业清单');
    const single = createFirstPartySourceComposition([first]);
    expect(single.registry.keys()).toEqual(['didi.campus']);
    expect([...single.rateLimits.keys()]).toEqual(['didi.campus']);
    for (const order of [manifests, manifests.toReversed()]) {
      const combined = createFirstPartySourceComposition(order);
      expect(combined.registry.keys()).toEqual(['didi.campus', 'didi.campus.elite']);
      expect(combined.catalog).toHaveLength(1);
      expect(combined.rateLimits.size).toBe(2);
    }
  });

  it('子集不能篡改专用企业的任一层声明或将来源移动到其他渠道', () => {
    const manifest = overlappingIndustries()[0]?.manifest;
    const member = manifest?.companies[0];
    const entry = member?.catalog[0];
    const source = entry?.sources[0];
    if (!manifest || !member || !entry || !source) throw new Error('缺少共享企业来源');
    for (const changed of [
      { ...entry, company: { ...entry.company, name: '其他企业' } },
      { ...entry, channel: { ...entry.channel, type: 'social' as const } },
      { ...entry, channel: { ...entry.channel, id: 'other' } },
      { ...entry, sources: [{ ...source, id: 'other' }] },
      { ...entry, sources: [{ ...source, config: { changed: true } }] },
    ]) {
      const modified = { ...member, catalog: [changed] };
      expect(() =>
        createFirstPartySourceComposition([{ ...manifest, companies: [modified] }]),
      ).toThrow(/Company runtime mismatch: didi/);
    }
  });

  it('共享标准协议按参数合并，同一企业不能再注入另一套实现', () => {
    const first = { ...internetTechnologyIndustryPackage, companies: [pine] };
    const second = { ...first, key: 'second', companies: [structuredClone(pine)] };
    const shared = createFirstPartySourceComposition([first, second]);
    expect(shared.registry.keys()).toEqual(['pine.campus', 'pine.intern', 'pine.social']);
    expect(() =>
      composeSourceRuntime([{ manifest: first, companies: [createProtocolRuntime(pine)] }]),
    ).toThrow(/Company runtime mismatch: pine/);
  });

  it('专用实现只按企业键和完整声明绑定，拒绝重复、遗漏、错配与越界', () => {
    const a = fixtureIndustry('alpha', 80).companies[0];
    const b = fixtureIndustry('beta', 81).companies[0];
    if (!a || !b) throw new Error('缺少合成企业');
    const manifest = {
      ...internetTechnologyIndustryPackage,
      companies: [structuredClone(a.member), b.member],
    };
    const valid = composeSourceRuntime([{ manifest, companies: [b, a] }]);
    expect(valid.registry.keys()).toEqual(['alpha.intern', 'beta.intern']);
    expect(() => composeSourceRuntime([{ manifest, companies: [a, a] }])).toThrow(
      /Duplicate company runtime: alpha/,
    );
    expect(() => composeSourceRuntime([{ manifest, companies: [a] }])).toThrow(
      /No adapter is registered for key: beta.intern/,
    );
    const changed = { ...a, member: { ...a.member, catalog: [] } };
    expect(() => composeSourceRuntime([{ manifest, companies: [changed, b] }])).toThrow(
      /Company runtime mismatch: alpha/,
    );
    const extra = { ...a, adapters: { ...a.adapters, ...b.adapters } };
    expect(() => composeSourceRuntime([{ manifest, companies: [extra, b] }])).toThrow(
      /Undeclared adapter: beta.intern/,
    );
  });

  it('执行侧的静态专用实现全部来自已安装公司，不保留标准协议或纯人工包装', () => {
    const expected = new Set(
      firstPartyIndustryPackages.flatMap((pack) =>
        pack.companies
          .filter((m) => !m.protocol && m.catalog.some((entry) => entry.sources.length))
          .map((m) => m.key),
      ),
    );
    expect(expected.size).toBe(68);
    expect(
      Object.values(customRuntimes)
        .map((r) => r.member.key)
        .sort(),
    ).toEqual([...expected].sort());
  });

  it('共享来源不能通过相同目录和不同项目参数改变采集范围', () => {
    const original = { ...internetTechnologyIndustryPackage, companies: [pine] };
    const changed = {
      ...original,
      key: 'second',
      companies: [
        { ...pine, protocol: { kind: 'feishu', subjects: { 暑期实习: 'campus' } } as const },
      ],
    };
    for (const order of [
      [original, changed],
      [changed, original],
    ])
      expect(() => composeIndustryCatalog(order)).toThrow(/source protocol: pine.intern/);
    expect(() =>
      composeIndustryCatalog([
        { ...original, companies: [{ ...qingtao, protocol: { kind: 'xym', ctmId: '' } }] },
      ]),
    ).toThrow(/Invalid campus project: qingtao.campus/);
  });

  it('拒绝含凭据的展示入口并保留已核实的 HTTP 地址', () => {
    const catalog = pine.catalog.map((entry) => ({
      ...entry,
      sources: entry.sources.map((source) => ({
        ...source,
        baseUrl: 'https://example:secret@example.org/jobs',
      })),
    }));
    expect(() =>
      composeIndustryCatalog([
        { ...internetTechnologyIndustryPackage, companies: [{ ...pine, catalog }] },
      ]),
    ).toThrow(/Invalid source entry URL: pine.intern/);
    expect(
      physicalSourceCatalog(firstPartySourceCatalog).find(
        ({ source }) => source.adapterKey === 'vision-group.campus',
      )?.source.baseUrl,
    ).toMatch(/^http:\/\/ehr\.vision-batt\.com:5000\//);
  });

  it.each([
    ['artificial-intelligence', 39, 44],
    ['embodied-intelligence', 37, 38],
    ['fintech', 20, 20],
    ['telecom', 25, 25],
    ['gaming', 41, 44],
    ['banking', 30, 30],
    ['quant-securities', 26, 26],
  ] as const)('核对 %s 的已验收渠道、物理来源和本地图片', (key, channels, sources) => {
    const industry = firstPartyIndustryPackages.find((item) => item.key === key);
    if (!industry) throw new Error('找不到行业插件');
    const catalog = composeIndustryCatalog([industry]);
    const physical = physicalSourceCatalog(catalog);
    expect(catalog.filter((row) => row.sources.length)).toHaveLength(channels);
    expect(physical).toHaveLength(sources);
    for (const { source } of physical) {
      expect(source.supportStatus, source.adapterKey).toBe('supported');
      expect(source.enabledByDefault, source.adapterKey).toBe(true);
    }
    // 宇树科技和米哈游复用原有公司图片，按宿主装配顺序解析媒体。
    const media = composePluginMedia(firstPartyIndustryPackages);
    const keys = ['industry.' + key, ...industry.companies.map((item) => 'company.' + item.key)];
    for (const id of keys) {
      const path = media.files.get(id);
      if (!path) throw new Error('缺少图片声明 ' + id);
      expect(statSync(new URL('../../src/' + path, import.meta.url)).size, id).toBeGreaterThan(0);
    }
  });

  it('validates activity links and requires a real expiration date with a time zone', () => {
    const link = {
      label: '春招',
      url: 'https://jobs.example.cn',
      expiresAt: '2028-02-29T18:00+08:00',
    };
    expect(isChannelLink(link)).toBe(true);
    for (const change of [
      { expiresAt: '2027-02-29T18:00Z' },
      { expiresAt: '2028-02-29T18:00' },
      { url: 'https://user:password@jobs.example.cn' },
      { url: 'file:///jobs' },
      { label: ' ' },
      { extra: 'unknown' },
    ])
      expect(isChannelLink({ ...link, ...change })).toBe(false);
  });
  it('两个行业声明同一公司 Logo 时，名称和别名都指向先扫描到的资源', () => {
    const packages = overlappingIndustries().map(({ manifest }) => ({
      ...manifest,
      extension: { description: '', media: { 'company.didi': manifest.key + '.png' } },
    }));
    for (const order of [packages, packages.toReversed()]) {
      const first = order[0];
      if (!first) throw new Error('缺少冲突测试插件');
      const media = composePluginMedia(order);
      expect(media.files.get('company.didi')).toBe(
        `sources/catalog/industries/${first.key}/media/${first.key}.png`,
      );
      expect(media.companyLogos['滴滴']).toBe('/plugin-media/company.didi');
      expect(media.companyLogos.DiDi).toBe(media.companyLogos['滴滴']);
    }
  });

  it('五家新增企业的行业归属、分区身份和中英文名称对应同一份本地资源', () => {
    const runtime = createFirstPartySourceComposition();
    const { companyLogos } = composePluginMedia(firstPartyIndustryPackages);
    const internet = 'internet-technology';
    const manufacturing = 'smart-manufacturing';
    const standard = ['intern', 'campus', 'social'];
    for (const [owner, id, slug, name, alias, partitions] of [
      [internet, 801, 'honor', '荣耀', 'HONOR', ['intern', 'campus', 'phd', 'social']],
      [internet, 802, 'lenovo', '联想', 'Lenovo', ['intern', 'campus', 'campus.leaders', 'social']],
      [internet, 803, 'transsion', '传音', 'Transsion', standard],
      [
        manufacturing,
        804,
        'insta360',
        '影石',
        'Insta360',
        ['intern', 'intern.social', 'campus', 'social'],
      ],
      [manufacturing, 805, 'roborock', '石头科技', 'Roborock', standard],
    ] as const) {
      const entries = runtime.catalog.filter((entry) => entry.company.slug === slug);
      const companyId = `018f0000-0000-7000-8000-000000000${String(id)}`;
      expect(entries.map(({ company }) => company.id)).toEqual([companyId, companyId, companyId]);
      const owners = [...runtime.companyIdsByIndustry]
        .filter(([, ids]) => ids.some((value) => value === companyId))
        .map(([key]) => key);
      expect(owners).toEqual([owner]);
      expect(entries.flatMap((entry) => entry.sources.map((s) => [s.id, s.adapterKey]))).toEqual(
        partitions.map((key, index) => [
          `018f0000-0000-7000-8000-00000000${String(id * 10 + index + 1)}`,
          `${slug}.${key}`,
        ]),
      );
      expect(companyLogos[name]).toBe(`/plugin-media/company.${slug}`);
      expect(companyLogos[alias]).toBe(companyLogos[name]);
    }
  });

  it('保留华为校园总表分流说明及原互联网目录，并注册全部可执行来源', () => {
    // 扩展公司单独验证，原互联网目录快照包含已生效的统一页长。
    const original = composeIndustryCatalog([internetTechnologyIndustryPackage]).filter(
      ({ company }) => !['honor', 'lenovo', 'transsion'].includes(company.slug),
    );
    expect(
      createHash('sha256')
        .update(JSON.stringify(stable(original)))
        .digest('hex'),
    ).toBe('9a4818bc7fcce577bd51545e81e4d17b7674a390939877f1b2b048830ab60221');
    const runtime = createFirstPartySourceComposition();
    expect(runtime.catalog).toEqual(firstPartySourceCatalog);
    expect(runtime.registry.keys()).toEqual(
      physicalSourceCatalog(runtime.catalog)
        .filter(({ source }) => source.supportStatus !== 'blocked')
        .map(({ source }) => source.adapterKey)
        .sort(),
    );
  });

  it('所有已注册适配器和 Worker 使用相同的招聘类型与限流配置', () => {
    const runtime = createFirstPartySourceComposition();
    for (const { source } of physicalSourceCatalog(runtime.catalog)) {
      if (source.supportStatus === 'blocked') continue;
      const key = source.adapterKey;
      const { metadata } = runtime.registry.resolve(key, source.config);
      expect(metadata.recruitmentType, key).toBe(source.recruitmentType);
      expect(metadata.defaultRateLimit, key).toEqual(source.defaultRateLimit);
      expect(runtime.rateLimits.get(key), key).toEqual(source.defaultRateLimit);
    }
    // 互联网原有的五秒和十秒间隔均不得因修复元数据而改变。
    expect(runtime.rateLimits.get('huawei.campus')).toEqual({ requestsPerMinute: 12, burst: 1 });
    expect(runtime.rateLimits.get('qihoo360.social')).toEqual({ requestsPerMinute: 6, burst: 1 });
  });

  it.each([
    [{ recruitmentType: 'mixed' }, /recruitment type mismatch: energy\.intern/],
    [
      { defaultRateLimit: { requestsPerMinute: 8, burst: 1 } },
      /rate limit mismatch: energy\.intern/,
    ],
    [
      { defaultRateLimit: { requestsPerMinute: 7, burst: 2 } },
      /rate limit mismatch: energy\.intern/,
    ],
  ] as const)('拒绝目录与适配器注册信息不一致的来源 %j', (change, error) => {
    const pack = fixtureIndustry('energy', 71);
    const runtime = pack.companies[0];
    if (!runtime) throw new Error('缺少合成公司');
    const member = {
      ...runtime.member,
      catalog: runtime.member.catalog.map((row) => ({
        ...row,
        sources: row.sources.map((source) => ({ ...source, ...change })),
      })),
    };
    expect(() =>
      composeSourceRuntime([
        {
          manifest: { ...pack.manifest, companies: [member] },
          companies: [{ ...runtime, member }],
        },
      ]),
    ).toThrow(error);
  });

  it('composes two real adapters in stable package order and permits repeated industry labels', () => {
    const a = fixtureIndustry('manufacturing', 70);
    const b = fixtureIndustry('energy', 71);
    const runtime = composeSourceRuntime([b, a]);
    expect(runtime.catalog.map((entry) => entry.company.slug)).toEqual(['energy', 'manufacturing']);
    expect(runtime.registry.resolve('energy.intern', {}).metadata.company.slug).toBe('energy');
    expect(runtime.rateLimits.get('energy.intern')).toEqual({ requestsPerMinute: 7, burst: 1 });
    expect(
      composeIndustryCatalog([a.manifest, { ...b.manifest, industry: a.manifest.industry }]),
    ).toHaveLength(2);
    expect(composeSourceRuntime([]).registry.keys()).toEqual([]);
    expect(composeIndustryCatalog([])).toEqual([]);
  });

  it('preserves both memberships and one implementation per physical source in either order', () => {
    const packs = overlappingIndustries();
    const result = composeSourceRuntime(packs);
    const reversed = composeSourceRuntime(packs.toReversed());
    expect(result.catalog).toHaveLength(1);
    const entry = result.catalog[0];
    if (!entry) throw new Error('Missing merged campus channel');
    expect(entry.company.slug).toBe('didi');
    expect([...result.companyIdsByIndustry]).toEqual([
      ['internet-technology', [entry.company.id]],
      ['smart-auto', [entry.company.id]],
    ]);
    expect(entry.sources.map((s) => s.adapterKey)).toEqual(['didi.campus', 'didi.campus.elite']);
    expect(result.registry.keys()).toEqual(['didi.campus', 'didi.campus.elite']);
    expect(result.rateLimits.size).toBe(2);
    expect(reversed.catalog).toEqual(result.catalog);
    expect(reversed.registry.keys()).toEqual(result.registry.keys());
    expect(reversed.companyIdsByIndustry).toEqual(result.companyIdsByIndustry);
    expect(reversed.rateLimits).toEqual(result.rateLimits);
  });

  it('rejects divergent shared metadata, configuration and implementation in either order', () => {
    const [a, b] = overlappingIndustries();
    if (!a || !b) throw new Error('Missing fixture industries');
    const runtime = b.companies[0];
    const entry = runtime?.member.catalog[0];
    const shared = entry?.sources[0];
    if (!runtime || !entry || !shared) throw new Error('Missing shared campus source');
    for (const [record, error] of [
      [{ ...entry, company: { ...entry.company, name: '别名冲突' } }, /company ID/],
      [
        {
          ...entry,
          channel: { ...entry.channel, enabledByDefault: !entry.channel.enabledByDefault },
        },
        /channel ID/,
      ],
      [{ ...entry, sources: [{ ...shared, config: { changed: true } }] }, /source ID/],
      [
        { ...entry, sources: [{ ...shared, id: 'different-source', slug: 'different-slug' }] },
        /adapter key/,
      ],
    ] as const) {
      const manifest = { ...b.manifest, companies: [{ ...runtime.member, catalog: [record] }] };
      for (const manifests of [
        [a.manifest, manifest],
        [manifest, a.manifest],
      ])
        expect(() => composeIndustryCatalog(manifests)).toThrow(error);
    }
    const register = runtime.adapters[shared.adapterKey];
    if (!register) throw new Error('Missing shared registration');
    const alternate = {
      ...b,
      companies: [
        {
          ...runtime,
          adapters: {
            ...runtime.adapters,
            [shared.adapterKey]: (registry: Parameters<typeof register>[0]) => {
              register(registry);
            },
          },
        },
      ],
    };
    for (const order of [
      [a, alternate],
      [alternate, a],
    ])
      expect(() => composeSourceRuntime(order)).toThrow(/Conflicting adapter implementation/);
  });

  it('rejects duplicate identities and inconsistent or missing runtime registrations', () => {
    const a = fixtureIndustry('manufacturing', 70);
    const b = fixtureIndustry('energy', 71);
    expect(() => composeSourceRuntime([a, a])).toThrow(/industry package key/);
    expect(() =>
      composeIndustryCatalog([
        { ...a.manifest, companies: [...a.manifest.companies, ...a.manifest.companies] },
      ]),
    ).toThrow(/company member key/);
    const company = a.companies[0];
    if (!company) throw new Error('Missing fixture company');
    expect(() =>
      composeSourceRuntime([
        {
          ...a,
          companies: [
            {
              ...company,
              adapters: {},
            },
          ],
        },
      ]),
    ).toThrow(/No adapter is registered/);
    expect(() => composeSourceRuntime([{ ...a, companies: b.companies }])).toThrow(
      /Company runtime mismatch/,
    );
    const bad = fixtureIndustry('energy', 70);
    expect(() => composeSourceRuntime([a, bad])).toThrow(/company ID/);
    const entry = b.manifest.companies[0]?.catalog[0];
    if (!entry) throw new Error('Missing fixture catalog');
    const firstEntry = company.member.catalog[0];
    if (!firstEntry) throw new Error('Missing first fixture catalog');
    expect(() =>
      composeIndustryCatalog([
        a.manifest,
        {
          ...b.manifest,
          companies: [{ key: 'energy', catalog: [{ ...entry, sources: firstEntry.sources }] }],
        },
      ]),
    ).toThrow(/source ID/);
    const invalidPlugin = {
      ...company.member,
      catalog: company.member.catalog.map((record) => ({
        ...record,
        sources: record.sources.map((source) => ({ ...source, config: { unexpected: true } })),
      })),
    };
    expect(() =>
      composeSourceRuntime([
        {
          ...a,
          manifest: { ...a.manifest, companies: [invalidPlugin] },
          companies: [{ ...company, member: invalidPlugin }],
        },
      ]),
    ).toThrow(/configuration is invalid/);
  });

  it('keeps the public catalog bundle free of execution implementations', () => {
    const result = buildSync({
      entryPoints: [
        fileURLToPath(new URL('../../src/sources/catalog/industry-packages.ts', import.meta.url)),
      ],
      bundle: true,
      write: false,
      metafile: true,
      platform: 'node',
      format: 'esm',
    });
    const inputs = Object.keys(result.metafile.inputs);
    expect(inputs.some((path) => path.endsWith('/companies/tencent/catalog.ts'))).toBe(true);
    expect(
      inputs.filter(
        (path) =>
          /(?:runtime|adapter|protocol|node_modules|persistence|tasks)\//.test(path) ||
          path.endsWith('/runtime.ts'),
      ),
    ).toEqual([]);
  });
});
