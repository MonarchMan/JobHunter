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
  it('原有互联网公司及职位来源的持久身份、配置、限流保持一致', () => {
    const original = composeIndustryCatalog([internetTechnologyIndustryPackage]).filter(
      ({ company }) => !['honor', 'lenovo', 'transsion'].includes(company.slug),
    );
    expect(
      createHash('sha256')
        .update(JSON.stringify(stable(original)))
        .digest('hex'),
    ).toBe('9a4818bc7fcce577bd51545e81e4d17b7674a390939877f1b2b048830ab60221');
  });

  it('内置纯目录只合并一次，运行时的归属、限流和适配器注册表独立', () => {
    const first = createFirstPartySourceComposition();
    const second = createFirstPartySourceComposition([...firstPartyIndustryPackages]);
    expect(resolveIndustryDirectory().catalog).toBe(firstPartySourceCatalog);
    expect(first.catalog).toBe(firstPartySourceCatalog);
    expect(second.catalog).toBe(first.catalog);
    expect(second.jobDirections).toBe(first.jobDirections);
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
    expect(resolveIndustryDirectory().catalog).toHaveLength(645);
  });

  it('北森和飞书按企业识别职类与职能，列表预筛只对已核实的租户开放', () => {
    const { registry } = createFirstPartySourceComposition();
    expect(registry.resolve('pine.intern', {}).metadata.canonicalEntryUrl).toBe(
      'https://vb4gv9levr.jobs.feishu.cn/690551/position/list',
    );
    expect(registry.resolve('atl.intern', {}).metadata.canonicalEntryUrl).toContain(
      'orgCode=0%2F9',
    );
    for (const key of ['atl.intern', 'fegroup.intern', 'horizon.intern', 'unisoc.intern'])
      expect(registry.resolve(key, {}).adapter.listFamily, key).toBeTypeOf('function');
    const row = { job_category: { id: '1' }, job_function: { id: '2' } };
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

  it('空集合与调换顺序的清单均不扩大执行范围', () => {
    const empty = createFirstPartySourceComposition([]);
    expect(empty.registry.keys()).toEqual([]);
    expect(empty.catalog).toEqual([]);
    expect(empty.rateLimits.size).toBe(0);
    const reversed = createFirstPartySourceComposition(firstPartyIndustryPackages.toReversed());
    expect(reversed.registry.keys()).toEqual(createFirstPartySourceComposition().registry.keys());
    expect(reversed.catalog).toEqual(firstPartySourceCatalog);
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
      expect(Object.fromEntries(combined.companyIdsByIndustry)).toEqual({
        'internet-technology': [combined.catalog[0]?.company.id],
        'smart-auto': [combined.catalog[0]?.company.id],
      });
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
    ['internet-technology', 23, 69, 75],
    ['smart-auto', 18, 52, 58],
    ['smart-manufacturing', 20, 57, 64],
    ['semiconductor', 15, 39, 39],
    ['new-energy', 41, 83, 87],
    ['artificial-intelligence', 15, 39, 44],
    ['embodied-intelligence', 15, 37, 38],
    ['fintech', 11, 23, 24],
    ['telecom', 14, 34, 35],
    ['gaming', 15, 41, 44],
    ['banking', 14, 32, 32],
    ['quant-securities', 16, 37, 38],
  ] as const)(
    '核对 %s 独立装配的企业、渠道、物理来源和本地图片',
    (key, companies, channels, sources) => {
      const industry = firstPartyIndustryPackages.find((item) => item.key === key);
      if (!industry) throw new Error('找不到行业插件');
      const runtime = createFirstPartySourceComposition([industry]);
      const { catalog } = runtime;
      const physical = physicalSourceCatalog(catalog);
      expect(catalog).toHaveLength(companies * 3);
      expect(catalog.filter((row) => row.sources.length)).toHaveLength(channels);
      expect(physical).toHaveLength(sources);
      if (key !== 'internet-technology' && key !== 'gaming') {
        for (const row of catalog)
          expect(row.channel.enabledByDefault, row.channel.slug).toBe(
            row.sources.some((s) => s.enabledByDefault),
          );
      }
      const blocked = new Set(['pinduoduo.social', 'jcet.campus']);
      for (const { source, company } of physical) {
        const id = source.adapterKey;
        const status = blocked.has(id)
          ? 'blocked'
          : id === 'didi.campus.elite'
            ? 'experimental'
            : 'supported';
        expect(source.supportStatus, id).toBe(status);
        if (blocked.has(id)) {
          expect(runtime.registry.keys()).not.toContain(id);
          continue;
        }
        expect(runtime.registry.resolve(id, source.config).metadata.company.slug, id).toBe(
          company.slug,
        );
        if (key === 'smart-auto' || key === 'semiconductor')
          expect(source.defaultRateLimit, id).toEqual({ requestsPerMinute: 60, burst: 1 });
      }
      // 共享公司图片按宿主的装配顺序解析，新能源只声明了企业图标。
      const media = composePluginMedia(firstPartyIndustryPackages);
      const keys = industry.companies.map((item) => 'company.' + item.key);
      if (key !== 'new-energy') keys.push('industry.' + key);
      if (key === 'semiconductor') {
        for (const member of industry.companies) {
          const company = member.catalog[0]?.company;
          if (!company) throw new Error('缺少企业');
          for (const alias of company.aliases)
            expect(media.companyLogos[alias]).toBe(media.companyLogos[company.name]);
        }
      }
      for (const id of keys) {
        const path = media.files.get(id);
        if (!path) throw new Error('缺少图片声明 ' + id);
        expect(statSync(new URL('../../src/' + path, import.meta.url)).size, id).toBeGreaterThan(0);
      }
    },
  );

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

  it('所有可执行来源在组合后都只注册一次，招聘类型与限流配置一致', () => {
    const runtime = createFirstPartySourceComposition();
    const enabled = physicalSourceCatalog(runtime.catalog).filter(
      ({ source }) => source.supportStatus !== 'blocked',
    );
    expect(runtime.registry.keys()).toEqual(enabled.map(({ source }) => source.adapterKey).sort());
    for (const { source } of enabled) {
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
    [{ config: { unexpected: true } }, /configuration is invalid/],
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

    if (!register) throw new Error('缺少共享实现');
    const alternate = {
      ...b,
      companies: [
        {
          ...runtime,
          adapters: { ...runtime.adapters, [shared.adapterKey]: register.bind(undefined) },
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
    if (!company) throw new Error('缺少样本企业');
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
