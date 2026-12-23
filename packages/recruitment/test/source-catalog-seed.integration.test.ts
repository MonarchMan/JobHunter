import { describe, expect, it } from 'vitest';
import {
  openSqliteDatabase,
  type SqliteDatabaseHandle,
} from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { parseId, utcInstant } from '@jobhunter/common/domain';
import { SqliteSettingsStore } from '../src/persistence/settings.js';
import { SqliteSyncRepository } from '../src/persistence/sync-repository.js';
import { firstPartySourceCatalog } from '../src/sources/catalog/industry-packages.js';
import {
  assertSourceCatalogAvailable,
  initializeSourceCatalog,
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

it('在执行时覆盖历史页长，保留其他站点参数和磁盘配置', async () => {
  await withDatabase((db) => {
    const keys = [
      'jd.campus',
      'baidu.social',
      'qihoo360.social',
      'didi.intern',
      'didi.social',
      'ctrip.campus',
      'mihoyo.intern',
    ];
    const entries = firstPartySourceCatalog.filter(({ sources }) =>
      sources.some((entry) => keys.includes(entry.adapterKey)),
    );
    const selected = new Map(
      entries.flatMap(({ sources }) => sources.map((entry) => [entry.adapterKey, entry.id])),
    );
    seedSourceCatalog(db, entries, { now: 1 });
    const repository = new SqliteSyncRepository(db);
    const update = db.prepare('UPDATE job_sources SET config_json = ? WHERE id = ?');
    const persisted = db.prepare('SELECT config_json FROM job_sources WHERE id = ?').pluck();
    const cases = [
      { key: 'jd.campus', config: { pageSize: 50, planIdList: ['47'] }, expectedPageSize: 100 },
      { key: 'baidu.social', config: {}, expectedPageSize: 20 },
      { key: 'didi.intern', config: { pageSize: 30 }, expectedPageSize: 50 },
      { key: 'didi.social', config: { pageSize: 16 }, expectedPageSize: 100 },
      { key: 'ctrip.campus', config: { pageSize: 10 }, expectedPageSize: 100 },
      { key: 'mihoyo.intern', config: { pageSize: 10 }, expectedPageSize: 100 },
      { key: 'qihoo360.social', config: { pageSize: 10000 }, expectedPageSize: 10000 },
    ];
    for (const { key, config, expectedPageSize } of cases) {
      const id = selected.get(key);
      if (!id) throw new Error(`Missing source: ${key}`);
      const raw = JSON.stringify(config);
      update.run(raw, id);
      expect(repository.getSource(parseId(id, 'JobSource'))?.config).toEqual({
        ...config,
        pageSize: expectedPageSize,
      });
      expect(persisted.get(id)).toBe(raw);
    }
  });
});

/** 用当前连接的累计写入差值检查整批 SQL，避免只看到最后一条语句的影响行数。 */
function seedChanges(
  db: SqliteDatabaseHandle['client'],
  entries: readonly SourceCatalogSeedRecord[],
  now: number,
): number {
  const total = db.prepare('SELECT total_changes()').pluck();
  const before = Number(total.get());
  seedSourceCatalog(db, entries, { now });
  return Number(total.get()) - before;
}

describe('首次对账保留原活动渠道的手动停用（LSM-016）', () => {
  it('先读旧支持状态，忽略健康更新时间，不导入其他招聘类型或新开通的入口', async () => {
    await withDatabase((db) => {
      const campusSeed = sample('non-active', 3);
      const campus = {
        ...campusSeed,
        channel: { ...campusSeed.channel, type: 'campus' as const },
      };
      const added = sample('new', 4);
      const settings = new SqliteSettingsStore(db);
      // 1、模拟旧实现上次应用实习类型，随后用户停用第一家公司，物理入口发生健康更新。
      seedSourceCatalog(
        db,
        [
          active,
          campus,
          {
            ...other,
            sources: other.sources.map((entry) => ({ ...entry, supportStatus: 'blocked' })),
          },
        ],
        { now: 1 },
      );
      db.exec(`UPDATE application_settings SET updated_at = 5 WHERE key = 'sources.activeChannel';
               UPDATE source_channels SET enabled = 0, updated_at = 6;
               UPDATE job_sources SET health_status = 'healthy', updated_at = 7;`);
      const expanded = [active, other, campus, added];
      // 2、旧 blocked 本次才转为支持；新增渠道并未参与旧类型选择。
      initializeSourceCatalog(db, expanded, utcInstant(8));
      expect(settings.get('sources.disabledChannels')).toEqual([active.channel.id]);
      settings.setSourceSyncChannel('campus', utcInstant(9));
      const enabled = db.prepare('SELECT id FROM source_channels WHERE enabled = 1 ORDER BY id');
      expect(enabled.pluck().all()).toEqual([campus.channel.id]);
      settings.setSourceSyncChannel('intern', utcInstant(10));
      expect(enabled.pluck().all()).toEqual([other.channel.id, added.channel.id]);
    });
  });

  it('空偏好也只初始化一次，之后不再从有效状态推断停用', async () => {
    await withDatabase((db) => {
      initializeSourceCatalog(db, [active], utcInstant(1));
      const settings = new SqliteSettingsStore(db);
      expect(settings.get('sources.disabledChannels')).toEqual([]);
      db.exec(`UPDATE application_settings SET updated_at = 2 WHERE key = 'sources.activeChannel';
               UPDATE source_channels SET enabled = 0, updated_at = 3;`);
      initializeSourceCatalog(db, [active], utcInstant(4));
      settings.setSourceSyncChannel('intern', utcInstant(5));
      expect(db.prepare('SELECT enabled FROM source_channels').pluck().get()).toBe(1);
      expect(settings.get('sources.disabledChannels')).toEqual([]);
    });
  });
});

describe('官网目录增量播种（IND-019）', () => {
  it('同一公司只尝试插入一次，改变渠道顺序或复用等价副本不会写入任何行', async () => {
    await withDatabase((db) => {
      const entries = [active, manual, other];
      // 1、即使重复 INSERT 的冲突分支没有实际改写行，也不应再次执行公司插入。
      db.exec(`CREATE TEMP TRIGGER reject_repeated_company BEFORE INSERT ON companies
               WHEN EXISTS (SELECT 1 FROM companies WHERE id=NEW.id)
               BEGIN SELECT RAISE(ABORT, 'repeated company'); END;`);
      expect(seedChanges(db, entries, 1)).toBe(7);
      db.exec('DROP TRIGGER reject_repeated_company');
      // 2、两家公司、三个渠道、两个来源的初次写入时刻都应保持不变。
      expect(seedChanges(db, [other, structuredClone(manual), active], 2)).toBe(0);
      expect(
        db
          .prepare(
            `SELECT created_at, updated_at FROM companies
             UNION SELECT created_at, updated_at FROM source_channels
             UNION SELECT created_at, updated_at FROM job_sources`,
          )
          .all(),
      ).toEqual([{ created_at: 1, updated_at: 1 }]);
    });
  });

  it('拒绝同一公司不同渠道声明互相冲突的元数据，避免按遍历顺序选择公司信息', async () => {
    await withDatabase((db) => {
      const conflict = { ...manual, company: { ...manual.company, name: '不一致' } };
      for (const entries of [
        [active, conflict],
        [conflict, active],
      ]) {
        expect(() => {
          assertSourceCatalogAvailable(db, entries);
        }).toThrow(/Conflicting company ID/);
        expect(() => {
          seedSourceCatalog(db, entries);
        }).toThrow(/Conflicting company ID/);
      }
      expect(db.prepare('SELECT COUNT(*) FROM companies').pluck().get()).toBe(0);
    });
  });

  it('逐项修改及还原元数据只写对应行，空值转换保留本地策略、游标和运行状态', async () => {
    await withDatabase((db) => {
      const original = [active, manual, other];
      seedSourceCatalog(db, original, { now: 1 });
      db.prepare(
        `UPDATE job_sources SET enabled=0, config_json='{"limit":7}', sync_policy_json='{"timeout":9}',
          cursor_json='{"page":5}', health_status='degraded', consecutive_failures=2,
          last_success_at=6, last_failure_at=8 WHERE id=?`,
      ).run(source.id);

      // 1、每轮只变一个值并恢复，覆盖所有更新条件，包括可空字段两个方向。
      const changes: SourceCatalogSeedRecord[] = [
        ...[
          { name: '更新名称' },
          { aliases: ['更新别名'] },
          { industry: null },
          { sizeTag: 'large' as const },
        ].map((patch) => ({ ...active, company: { ...active.company, ...patch } })),
        { ...active, channel: { ...active.channel, supportNote: '渠道说明' } },
        ...[
          { coverageRole: 'supplemental' as const },
          { baseUrl: 'https://careers.example.com/new' },
          { supportStatus: 'blocked' as const },
          { supportNote: '来源说明' },
        ].map((patch) => ({ ...active, sources: [{ ...source, ...patch }] })),
      ];
      for (const changed of changes) {
        const entries = [changed, { ...manual, company: changed.company }, other];
        expect(seedChanges(db, entries, 10)).toBe(1);
        expect(seedChanges(db, entries, 11)).toBe(0);
        expect(seedChanges(db, original, 12)).toBe(1);
      }

      // 2、修改可空说明后再清空，时间戳只推进到最后一次真实变更。
      expect(
        db
          .prepare(
            `SELECT created_at, updated_at, enabled, config_json, sync_policy_json, cursor_json,
             support_note, health_status, consecutive_failures, last_success_at, last_failure_at
             FROM job_sources WHERE id=?`,
          )
          .get(source.id),
      ).toEqual({
        created_at: 1,
        updated_at: 12,
        enabled: 0,
        config_json: '{"limit":7}',
        sync_policy_json: '{"timeout":9}',
        cursor_json: '{"page":5}',
        support_note: null,
        health_status: 'degraded',
        consecutive_failures: 2,
        last_success_at: 6,
        last_failure_at: 8,
      });
      expect(
        db.prepare('SELECT slug, updated_at FROM source_channels ORDER BY slug').all(),
      ).toEqual([
        { slug: 'active-campus', updated_at: 1 },
        { slug: 'active-intern', updated_at: 12 },
        { slug: 'additional-intern', updated_at: 1 },
      ]);
    });
  });
});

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
