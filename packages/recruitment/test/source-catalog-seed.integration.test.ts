import { describe, expect, it } from 'vitest';
import {
  openSqliteDatabase,
  type SqliteDatabaseHandle,
} from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import {
  assertSourceCatalogAvailable,
  seedSourceCatalog,
  type SourceCatalogSeedRecord,
} from '../src/persistence/source-catalog-seed.js';
import { fixtureIndustry } from './fixtures/industry-packages.js';

/** 只使用合成的行业和临时数据库，各验证场景之间不共享用户设置。 */
async function withDatabase(test: (db: SqliteDatabaseHandle['client']) => void): Promise<void> {
  const root = await createTemporaryDataRoot('jh-seed-identity-');
  const database = openSqliteDatabase({ dataRoot: root.path });
  try {
    test(database.client);
  } finally {
    database.close();
    await root.cleanup();
  }
}

/** 取出单一公司、渠道和来源，避免用生产组合结果作为预期值。 */
function sample(key: string, sequence: number): SourceCatalogSeedRecord {
  const entry = fixtureIndustry(key, sequence).manifest.companies[0]?.catalog[0];
  if (!entry) throw new Error('Missing catalog fixture.');
  return entry;
}

const active = sample('active', 1);
const other = sample('additional', 2);
const source = active.sources[0];
if (!source) throw new Error('Missing source fixture.');
const manual = {
  company: active.company,
  channel: {
    ...active.channel,
    id: '018f0000-0000-7000-8000-000000000014',
    slug: 'active-campus',
    type: 'campus',
    links: {
      portal: {
        label: '校园招聘',
        url: 'https://careers.example.com/campus',
        expiresAt: '2030-01-01T00:00:00Z',
      },
    },
  },
  sources: [],
} as const;

describe('官网持久目录身份（IND-014）', () => {
  it('启动检查与播种均拒绝遗漏、身份漂移及父子改绑，包含纯人工渠道', async () => {
    await withDatabase((db) => {
      seedSourceCatalog(db, [active, manual], { now: 1 });
      const alternatives: readonly (readonly SourceCatalogSeedRecord[])[] = [
        [active],
        [manual, { ...active, sources: [] }],
        [active, { ...manual, company: other.company }],
        [active, { ...manual, channel: { ...manual.channel, id: other.channel.id } }],
        [active, { ...manual, channel: { ...manual.channel, type: 'social' } }],
        [active, { ...manual, channel: { ...manual.channel, slug: 'renamed' } }],
        [manual, { ...active, sources: [{ ...source, id: other.channel.id }] }],
        [manual, { ...active, sources: [{ ...source, slug: 'changed' }] }],
        [manual, { ...active, sources: [{ ...source, adapterKey: 'changed.intern' }] }],
        [
          { ...active, sources: [] },
          { ...manual, sources: [source] },
        ],
        [manual, { ...active, sources: [] }, { ...other, sources: [source] }],
        ...[
          { ...active.company, id: other.company.id },
          { ...active.company, slug: 'changed' },
        ].map((company) => [active, manual].map((entry) => ({ ...entry, company }))),
      ];
      for (const entries of alternatives) {
        expect(() => {
          assertSourceCatalogAvailable(db, entries);
        }).toThrow(/Source plugin unavailable/);
        expect(() => {
          seedSourceCatalog(db, entries, { now: 2 });
        }).toThrow(/Source plugin unavailable/);
      }
      expect(db.prepare('SELECT slug, updated_at FROM companies').all()).toEqual([
        { slug: 'active', updated_at: 1 },
      ]);
    });
  });

  it('允许新增公司、渠道和来源，重复播种保留设置及健康历史', async () => {
    await withDatabase((db) => {
      seedSourceCatalog(db, [active], { now: 1 });
      db.exec(`UPDATE companies SET enabled = 0;
               UPDATE source_channels SET enabled = 0;
               UPDATE job_sources SET enabled = 0, config_json = '{"limit":7}',
                 health_status = 'degraded', consecutive_failures = 2, last_success_at = 10;`);
      const expanded = [other, manual, active];
      assertSourceCatalogAvailable(db, expanded);
      seedSourceCatalog(db, expanded, { now: 20 });
      seedSourceCatalog(db, expanded.toReversed(), { now: 30 });
      expect(db.prepare('SELECT count(*) FROM source_channels').pluck().get()).toBe(3);
      expect(db.prepare('SELECT count(*) FROM job_sources').pluck().get()).toBe(2);
      expect(
        db
          .prepare(
            `SELECT c.enabled AS company, h.enabled AS channel, s.enabled AS source,
                  s.config_json, s.health_status, s.consecutive_failures, s.last_success_at
           FROM job_sources s JOIN companies c ON c.id = s.company_id
           JOIN source_channels h ON h.id = s.channel_id WHERE s.id = ?`,
          )
          .get(source.id),
      ).toEqual({
        company: 0,
        channel: 0,
        source: 0,
        config_json: '{"limit":7}',
        health_status: 'degraded',
        consecutive_failures: 2,
        last_success_at: 10,
      });
    });
  });

  it('平台专属公司及来源无需声明，官网也不能复用其 ID 或稳定键', async () => {
    await withDatabase((db) => {
      db.exec(`INSERT INTO companies(id,slug,name,enabled,created_at,updated_at)
                 VALUES ('external','provider-company','平台公司',1,1,1);
               INSERT INTO company_external_identities(provider_key,external_company_id,company_id)
                 VALUES ('boss','external-company','external');
               INSERT INTO job_sources(id,slug,adapter_key,coverage_role,base_url,sync_policy_version,
                  sync_policy_json,enabled,support_status,health_status,created_at,updated_at,source_kind,provider_key)
                 VALUES ('provider','boss-recommend','boss.recommend',NULL,'https://example.com',
                  'fixture','{}',0,'experimental','unknown',1,1,'platform','boss');`);
      assertSourceCatalogAvailable(db, []);
      const conflicts = [
        { ...active, company: { ...active.company, id: 'external' } },
        { ...active, company: { ...active.company, slug: 'provider-company' } },
        { ...active, sources: [{ ...source, id: 'provider' }] },
        { ...active, sources: [{ ...source, slug: 'boss-recommend' }] },
        { ...active, sources: [{ ...source, adapterKey: 'boss.recommend' }] },
      ];
      for (const entry of conflicts)
        expect(() => {
          seedSourceCatalog(db, [entry]);
        }).toThrow(/non-official record/);
      seedSourceCatalog(db, [active]);
      assertSourceCatalogAvailable(db, [active]);
      expect(db.prepare("SELECT name FROM companies WHERE id='external'").pluck().get()).toBe(
        '平台公司',
      );
      expect(
        db.prepare("SELECT base_url FROM job_sources WHERE source_kind='platform'").pluck().get(),
      ).toBe('https://example.com');
    });
  });

  it('新增来源写入失败时也回滚同一批次先前写入的公司和渠道', async () => {
    await withDatabase((db) => {
      seedSourceCatalog(db, [active], { now: 1 });
      db.exec(`CREATE TRIGGER reject_source BEFORE INSERT ON job_sources
               WHEN NEW.slug = 'additional-intern' BEGIN SELECT RAISE(ABORT, 'rejected'); END;`);
      expect(() => {
        seedSourceCatalog(db, [active, manual, other], { now: 2 });
      }).toThrow('rejected');
      expect(db.prepare('SELECT slug, updated_at FROM companies').all()).toEqual([
        { slug: 'active', updated_at: 1 },
      ]);
      expect(db.prepare('SELECT slug FROM source_channels').pluck().all()).toEqual([
        'active-intern',
      ]);
    });
  });
});
