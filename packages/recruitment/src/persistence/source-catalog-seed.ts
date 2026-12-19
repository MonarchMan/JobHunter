import type Database from 'better-sqlite3';

/** 启动与播种共用同一身份检查，拒绝卸载或改绑已有条目，允许新增。 */
export function assertSourceCatalogAvailable(
  database: Database.Database,
  records: readonly SourceCatalogSeedRecord[],
): void {
  // 1、宿主已合并共享渠道和来源，重复 ID 不能在构建索引时覆盖前一项。
  const companies = new Map<string, string>();
  const channels = new Map<string, SourceCatalogSeedRecord>();
  const sources = new Map<
    string,
    { source: SourceCatalogSeedRecord['sources'][number]; record: SourceCatalogSeedRecord }
  >();
  for (const record of records) {
    const { company, channel } = record;
    if (companies.has(company.id) && companies.get(company.id) !== company.slug)
      throw new TypeError(`Conflicting company ID: ${company.id}`);
    companies.set(company.id, company.slug);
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
      JSON.stringify(Object.fromEntries(companies)),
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

/** 幂等写入公司、渠道和职位来源目录。 */
export function seedSourceCatalog(
  database: Database.Database,
  records: readonly SourceCatalogSeedRecord[],
  options: SeedSourceCatalogOptions = {},
): void {
  const now = options.now ?? Date.now();
  const syncPolicyVersion = options.syncPolicyVersion ?? 'v2';
  const syncPolicyJson = JSON.stringify(options.syncPolicy ?? defaultSyncPolicy);
  const insertCompany = database.prepare(
    `INSERT INTO companies
       (id, slug, name, aliases_json, industry, size_tag, enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       aliases_json = excluded.aliases_json,
       industry = excluded.industry,
       size_tag = excluded.size_tag,
       updated_at = excluded.updated_at`,
  );
  const insertChannel = database.prepare(
    `INSERT INTO source_channels
       (id, company_id, channel, slug, enabled, support_note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       support_note = excluded.support_note,
       updated_at = excluded.updated_at`,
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
       updated_at = excluded.updated_at`,
  );

  const seed = database.transaction(() => {
    // 先取得写锁再核对完整目录，避免启动预检后另一宿主改动归属。
    assertSourceCatalogAvailable(database, records);
    for (const record of records) {
      insertCompany.run(
        record.company.id,
        record.company.slug,
        record.company.name,
        JSON.stringify(record.company.aliases),
        record.company.industry,
        record.company.sizeTag,
        now,
        now,
      );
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
