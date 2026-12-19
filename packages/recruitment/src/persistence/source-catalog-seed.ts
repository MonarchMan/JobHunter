import { isDeepStrictEqual } from 'node:util';
import type Database from 'better-sqlite3';
import { utcInstant } from '@jobhunter/common/domain';
import { SqliteSettingsStore } from './settings.js';

/** 启动与播种共用同一身份检查，拒绝卸载或改绑已有条目，允许新增。 */
export function assertSourceCatalogAvailable(
  database: Database.Database,
  records: readonly SourceCatalogSeedRecord[],
): void {
  validateSourceCatalog(database, records);
}

/** 完整验证本次目录并返回唯一公司索引，避免同一公司不同渠道的元数据相互覆盖。 */
function validateSourceCatalog(
  database: Database.Database,
  records: readonly SourceCatalogSeedRecord[],
): ReadonlyMap<string, SourceCatalogSeedRecord['company']> {
  // 1、宿主已合并共享渠道和来源，重复 ID 不能在构建索引时覆盖前一项。
  const companies = new Map<string, SourceCatalogSeedRecord['company']>();
  const channels = new Map<string, SourceCatalogSeedRecord>();
  const sources = new Map<
    string,
    { source: SourceCatalogSeedRecord['sources'][number]; record: SourceCatalogSeedRecord }
  >();
  for (const record of records) {
    const { company, channel } = record;
    const existing = companies.get(company.id);
    if (existing && !isDeepStrictEqual(existing, company))
      throw new TypeError(`Conflicting company ID: ${company.id}`);
    if (!existing) companies.set(company.id, company);
    if (channels.has(channel.id)) throw new TypeError(`Duplicate channel ID: ${channel.id}`);
    channels.set(channel.id, record);
    for (const source of record.sources) {
      if (sources.has(source.id)) throw new TypeError(`Duplicate source ID: ${source.id}`);
      sources.set(source.id, { source, record });
    }
  }

  // 2、从渠道反查官网公司。仅有人工入口的渠道也有稳定身份，平台独有公司没有官网渠道。
  const existingChannels = database
    .prepare(
      `SELECT h.id, h.slug, h.channel, h.company_id, c.slug AS company_slug
       FROM source_channels h LEFT JOIN companies c ON c.id = h.company_id`,
    )
    .all() as {
    id: string;
    slug: string;
    channel: string;
    company_id: string;
    company_slug: string | null;
  }[];
  for (const row of existingChannels) {
    const entry = channels.get(row.id);
    if (
      entry?.company.id !== row.company_id ||
      entry.company.slug !== row.company_slug ||
      entry.channel.slug !== row.slug ||
      entry.channel.type !== row.channel
    )
      throw new TypeError(
        `Source plugin unavailable or identity changed: ${row.company_slug ?? row.company_id}/${row.slug} (${row.id}).`,
      );
  }

  // 3、官网来源同时绑定公司、渠道和适配器；同名新 ID 不能接管旧职位及用户配置。
  const existingSources = database
    .prepare(
      `SELECT id, slug, adapter_key, company_id, channel_id
       FROM job_sources WHERE source_kind = 'official'`,
    )
    .all() as {
    id: string;
    slug: string;
    adapter_key: string;
    company_id: string;
    channel_id: string;
  }[];
  for (const row of existingSources) {
    const entry = sources.get(row.id);
    if (
      entry?.source.slug !== row.slug ||
      entry.source.adapterKey !== row.adapter_key ||
      entry.record.company.id !== row.company_id ||
      entry.record.channel.id !== row.channel_id
    ) {
      throw new TypeError(
        `Source plugin unavailable or identity changed: ${row.slug} (${row.adapter_key}). Restore its industry package before starting.`,
      );
    }
  }

  // 4、平台及其他非官网记录无需出现在插件清单中，但新增官网条目不能复用它们的身份。
  const reserved = database
    .prepare(
      `SELECT c.slug FROM json_each(?) incoming
       JOIN companies c ON c.id = incoming.key OR c.slug = incoming.value
       WHERE NOT EXISTS (SELECT 1 FROM source_channels h WHERE h.company_id = c.id)
       UNION ALL
       SELECT s.slug FROM json_each(?) incoming
       JOIN job_sources s ON s.id = incoming.key OR s.slug = incoming.value ->> 0
                            OR s.adapter_key = incoming.value ->> 1
       WHERE s.source_kind <> 'official'
       LIMIT 1`,
    )
    .pluck()
    .get(
      JSON.stringify(Object.fromEntries([...companies].map(([id, company]) => [id, company.slug]))),
      JSON.stringify(
        Object.fromEntries(
          [...sources].map(([id, { source }]) => [id, [source.slug, source.adapterKey]]),
        ),
      ),
    );
  if (typeof reserved === 'string')
    throw new TypeError(
      `Source plugin identity conflicts with a non-official record: ${reserved}.`,
    );
  return companies;
}

/** 数据库查询结果对应的行结构。 */
export interface SourceCatalogSeedRecord {
  readonly company: {
    readonly id: string;
    readonly slug: string;
    readonly name: string;
    readonly aliases: readonly string[];
    readonly industry: string | null;
    readonly sizeTag: 'large' | 'medium' | 'other';
  };
  readonly channel: {
    readonly id: string;
    readonly slug: string;
    readonly type: 'intern' | 'campus' | 'social';
    readonly enabledByDefault: boolean;
    readonly supportNote: string | null;
  };
  readonly sources: readonly {
    readonly id: string;
    readonly slug: string;
    readonly adapterKey: string;
    readonly recruitmentType: 'social' | 'campus' | 'mixed';
    readonly baseUrl: string;
    readonly config: Readonly<Record<string, unknown>>;
    readonly enabledByDefault: boolean;
    readonly supportStatus: 'experimental' | 'supported' | 'blocked';
    readonly supportNote: string | null;
    readonly coverageRole: 'required' | 'supplemental';
  }[];
}

const defaultSyncPolicy = {
  staleAfterMisses: 1,
  closeAfterMisses: 2,
  degradedAfterFailures: 2,
  unhealthyAfterFailures: 4,
  enrichNewRevisions: false,
  requestTimeoutMs: 15_000,
} as const;

/** 数据库查询结果对应的行结构。 */
export interface SeedSourceCatalogOptions {
  readonly now?: number;
  readonly syncPolicyVersion?: string;
  readonly syncPolicy?: Readonly<Record<string, unknown>>;
}

/** 在同一写事务内先读取旧目录的手动开关，再导入新入口和支持状态。 */
export function initializeSourceCatalog(
  database: Database.Database,
  records: readonly SourceCatalogSeedRecord[],
  now = utcInstant(Date.now()),
): void {
  database
    .transaction(() => {
      new SqliteSettingsStore(database).initializeChannelPreferences(now);
      seedSourceCatalog(database, records, { now });
    })
    .immediate();
}

/** 只更新由官网目录维护且实际变化的字段，保留本地配置、运行状态和未变化行的时间戳。 */
export function seedSourceCatalog(
  database: Database.Database,
  records: readonly SourceCatalogSeedRecord[],
  options: SeedSourceCatalogOptions = {},
): void {
  const now = options.now ?? Date.now();
  const syncPolicyVersion = options.syncPolicyVersion ?? 'v2';
  const syncPolicyJson = JSON.stringify(options.syncPolicy ?? defaultSyncPolicy);
  // 可空元数据从空值变为有值或反向清空时也要写入，使用 SQLite 的 IS NOT 比较。
  const insertCompany = database.prepare(
    `INSERT INTO companies
       (id, slug, name, aliases_json, industry, size_tag, enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       aliases_json = excluded.aliases_json,
       industry = excluded.industry,
       size_tag = excluded.size_tag,
       updated_at = excluded.updated_at
     WHERE companies.name IS NOT excluded.name
        OR companies.aliases_json IS NOT excluded.aliases_json
        OR companies.industry IS NOT excluded.industry
        OR companies.size_tag IS NOT excluded.size_tag`,
  );
  const insertChannel = database.prepare(
    `INSERT INTO source_channels
       (id, company_id, channel, slug, enabled, support_note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       support_note = excluded.support_note,
       updated_at = excluded.updated_at
     WHERE source_channels.support_note IS NOT excluded.support_note`,
  );
  const insertSource = database.prepare(
    `INSERT INTO job_sources
       (id, company_id, channel_id, slug, adapter_key, coverage_role, base_url, config_json,
        sync_policy_version, sync_policy_json, enabled, support_status, support_note,
        health_status, consecutive_failures, last_success_at, last_failure_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown', 0, NULL, NULL, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       coverage_role = excluded.coverage_role,
       base_url = excluded.base_url,
       support_status = excluded.support_status,
       support_note = excluded.support_note,
       updated_at = excluded.updated_at
     WHERE job_sources.coverage_role IS NOT excluded.coverage_role
        OR job_sources.base_url IS NOT excluded.base_url
        OR job_sources.support_status IS NOT excluded.support_status
        OR job_sources.support_note IS NOT excluded.support_note`,
  );

  const seed = database.transaction(() => {
    // 1、先取得写锁再核对完整目录，避免启动预检后另一宿主改动归属。
    const companies = validateSourceCatalog(database, records);
    // 2、同一公司可有多个渠道，只执行一次公司写入，再按父子顺序处理渠道与来源。
    for (const company of companies.values()) {
      insertCompany.run(
        company.id,
        company.slug,
        company.name,
        JSON.stringify(company.aliases),
        company.industry,
        company.sizeTag,
        now,
        now,
      );
    }
    for (const record of records) {
      insertChannel.run(
        record.channel.id,
        record.company.id,
        record.channel.type,
        record.channel.slug,
        record.channel.enabledByDefault ? 1 : 0,
        record.channel.supportNote,
        now,
        now,
      );
      for (const source of record.sources) {
        insertSource.run(
          source.id,
          record.company.id,
          record.channel.id,
          source.slug,
          source.adapterKey,
          source.coverageRole,
          source.baseUrl,
          JSON.stringify(source.config),
          syncPolicyVersion,
          syncPolicyJson,
          source.enabledByDefault ? 1 : 0,
          source.supportStatus,
          source.supportNote,
          now,
          now,
        );
      }
    }
  });
  seed.immediate();
}
