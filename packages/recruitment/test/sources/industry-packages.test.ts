import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { describe, expect, it } from 'vitest';
import {
  composeIndustryCatalog,
  physicalSourceCatalog,
} from '../../src/sources/catalog/industry-package.js';
import { firstPartySourceCatalog } from '../../src/sources/catalog/industry-packages.js';
import { composeSourceRuntime } from '../../src/sources/catalog/runtime.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { fixtureIndustry } from '../fixtures/industry-packages.js';

/** 固定键序后比较迁移前完整目录，包含 ID、配置、默认启停和限流。 */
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

describe('compiled company and industry plugins', () => {
  it('preserves the full pre-plugin catalog and registers all executable sources', () => {
    expect(
      createHash('sha256')
        .update(JSON.stringify(stable(firstPartySourceCatalog)))
        .digest('hex'),
    ).toBe('3526e3170105293d17940eff9fe2f1b4170b00dd8aa4632c65b5f4f582423a43');
    const runtime = createFirstPartySourceComposition();
    expect(runtime.catalog).toEqual(firstPartySourceCatalog);
    expect(runtime.registry.keys()).toHaveLength(63);
    expect(physicalSourceCatalog(runtime.catalog)).toHaveLength(64);
  });

  it('composes two real adapters in host order and permits repeated industry labels', () => {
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

  it('rejects duplicate identities and inconsistent or missing runtime registrations', () => {
    const a = fixtureIndustry('manufacturing', 70);
    const b = fixtureIndustry('energy', 71);
    expect(() => composeSourceRuntime([a, a])).toThrow(/industry package key/);
    expect(() =>
      composeIndustryCatalog([a.manifest, { ...b.manifest, companies: a.manifest.companies }]),
    ).toThrow(/company plugin key/);
    const company = a.companies[0];
    if (!company) throw new Error('Missing fixture company');
    expect(() =>
      composeSourceRuntime([
        {
          ...a,
          companies: [
            {
              ...company,
              registerAdapters() {
                /* 合成缺失实现。 */
              },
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
    const firstEntry = company.plugin.catalog[0];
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
      ...company.plugin,
      catalog: company.plugin.catalog.map((record) => ({
        ...record,
        sources: record.sources.map((source) => ({ ...source, config: { unexpected: true } })),
      })),
    };
    expect(() =>
      composeSourceRuntime([
        {
          ...a,
          manifest: { ...a.manifest, companies: [invalidPlugin] },
          companies: [{ ...company, plugin: invalidPlugin }],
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
