import { latestSourceScans } from './scan-task-sql.js';
import { periodicConfigProjection } from '@jobhunter/common/persistence/periodic-config';
import {
  webSourceJobCountsSchema,
  webSourceSchema,
  type WebSource,
  type WebSourceChannel,
  type WebSourceJobCounts,
} from '@jobhunter/recruitment/contracts/web';
import type { WebSourceRepository } from '../sync/web-source-service.js';
import type { IndustrySourceVisibility } from '../contracts/extensions.js';
import { utcInstant, type JobSourceId } from '@jobhunter/common/domain';
import { SqliteSettingsStore } from './settings.js';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import type {
  FirstPartyPhysicalSourceSeed,
  FirstPartySourceChannelSeed,
} from '../sources/catalog/types.js';
import type { ChannelLinks } from '../sources/catalog/channel-link.js';

// 公司搜索在分页前完成，计数与公司 ID 查询使用同一谓词。
const companySearch = `AND (
  instr(lower(company.name), @keyword) > 0
  OR instr(lower(company.slug), @keyword) > 0
  OR EXISTS (SELECT 1 FROM json_each(company.aliases_json) alias
    WHERE alias.type = 'text' AND instr(lower(alias.value), @keyword) > 0)
)`;

/** 计数、分页和批量同步先按可见渠道取行业并集，再与公司关键词求交集。空行业集合不匹配任何渠道。 */
function companyFilter(
  visibility: IndustrySourceVisibility | undefined,
  keyword: string,
  industryChannelIds: readonly string[] | undefined,
): { where: string; parameters: Record<string, string> } {
  const parameters: Record<string, string> = {
    blocked: JSON.stringify([...(visibility?.blockedChannels ?? [])]),
  };
  let where = 'WHERE channel.id NOT IN (SELECT value FROM json_each(@blocked))';
  if (industryChannelIds !== undefined) {
    where += ' AND channel.id IN (SELECT value FROM json_each(@industryChannels))';
    parameters.industryChannels = JSON.stringify(industryChannelIds);
  }
  if (keyword) {
    where += ' ' + companySearch;
    parameters.keyword = keyword.toLowerCase();
  }
  return { where, parameters };
}

/** 数据库查询结果对应的行结构。 */
interface SourceRow {
  readonly id: string;
  readonly company_id: string;
  readonly company_name: string;
  readonly channel_id: string;
  readonly base_url: string;
  readonly slug: string;
  readonly adapter_key: string;
  readonly coverage_role: WebSource['coverageRole'];
  readonly channel: WebSourceChannel['channel'];
  readonly enabled: number;
  readonly company_enabled: number;
  readonly channel_enabled: number;
  readonly support_status: WebSource['supportStatus'];
  readonly health_status: WebSource['healthStatus'];
  readonly consecutive_failures: number;
  readonly last_success_at: number | null;
  readonly last_failure_at: number | null;
  readonly run_id: string | null;
  readonly run_status: NonNullable<WebSource['latestRun']>['status'] | null;
  readonly coverage: NonNullable<WebSource['latestRun']>['coverage'] | null;
  readonly stats_json: string | null;
  readonly error_category: string | null;
  readonly error_summary: string | null;
  readonly started_at: number | null;
  readonly finished_at: number | null;
  readonly cron_expression: string | null;
  readonly timezone: string | null;
  readonly schedule_enabled: number | null;
  readonly next_run_at: number | null;
}

// 同一计划可能覆盖多个物理来源。每条查询只展开一次成员，避免按来源重复解析计划 JSON。
const selection = `
  WITH plans AS MATERIALIZED (
    SELECT id, payload_json, cron_expression, timezone, enabled, next_run_at
    FROM ${periodicConfigProjection} WHERE task_type='source.sync'
  ), members AS (
    SELECT member.value AS source_id, min(plan.id) AS plan_id
    FROM plans plan JOIN json_each(plan.payload_json,'$.sourceIds') member
    WHERE plan.enabled=1 GROUP BY member.value
  )
  SELECT source.id, source.company_id, source.channel_id, company.name AS company_name, source.base_url,
         source.slug, source.adapter_key, source.coverage_role, channel.channel,
         source.enabled, company.enabled AS company_enabled,
         channel.enabled AS channel_enabled, source.support_status, source.health_status,
         source.consecutive_failures, source.last_success_at, source.last_failure_at,
         run.id AS run_id, run.status AS run_status, run.coverage, run.stats_json,
         run.error_category, run.error_summary, run.started_at, run.finished_at,
         schedule.cron_expression, schedule.timezone, schedule.enabled AS schedule_enabled,
         schedule.next_run_at
  FROM job_sources source
  JOIN companies company ON company.id = source.company_id
  JOIN source_channels channel ON channel.id = source.channel_id
  LEFT JOIN ${latestSourceScans} run ON run.source_id=source.id AND run.position=1
  LEFT JOIN members ON members.source_id=source.id
  LEFT JOIN plans schedule ON schedule.id=coalesce(members.plan_id,source.id)`;

/** 数据库查询结果对应的行结构。 */
function instant(value: number | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

/** 逻辑渠道描述要获取的职位性质，实习职位也可能来自社招或混合门户。 */
function recruitmentChannels(channel: SourceRow['channel']): WebSource['recruitmentChannels'] {
  return channel === 'intern' ? ['internship'] : [channel];
}

/** 招聘类型属于物理入口。目录缺失时不能根据渠道名猜测官网类型。 */
function source(
  row: SourceRow,
  catalog: ReadonlyMap<string, FirstPartyPhysicalSourceSeed>,
  blocked?: ReadonlySet<string>,
): WebSource {
  const entry = catalog.get(row.id);
  if (!entry) throw new TypeError(`Source missing from catalog: ${row.adapter_key}`);
  const { recruitmentType, defaultRateLimit } = entry;
  return webSourceSchema.parse({
    id: row.id,
    companyId: row.company_id,
    channelId: row.channel_id,
    companyName: row.company_name,
    officialUrl: row.base_url,
    slug: row.slug,
    adapterKey: row.adapter_key,
    coverageRole: row.coverage_role,
    recruitmentType,
    // 仅单令牌来源有固定最小间隔，允许突发时不能将平均速率当作硬下限展示。
    ...(defaultRateLimit.burst === 1
      ? { minimumRequestIntervalMs: 60_000 / defaultRateLimit.requestsPerMinute }
      : {}),
    recruitmentChannels: recruitmentChannels(row.channel),
    enabled: row.enabled === 1,
    ...(blocked?.has(row.id) ? { extensionDisabled: true } : {}),
    effectiveEnabled:
      !blocked?.has(row.id) &&
      row.support_status !== 'blocked' &&
      row.enabled === 1 &&
      row.company_enabled === 1 &&
      row.channel_enabled === 1,
    supportStatus: row.support_status,
    healthStatus: row.health_status,
    consecutiveFailures: row.consecutive_failures,
    lastSuccessAt: instant(row.last_success_at),
    lastFailureAt: instant(row.last_failure_at),
    latestRun:
      row.run_id && row.run_status && row.coverage && row.started_at !== null
        ? {
            id: row.run_id,
            status: row.run_status,
            coverage: row.coverage,
            stats: z
              .record(z.string(), z.number())
              .parse(JSON.parse(row.stats_json ?? '{}') as unknown),
            errorCategory: row.error_category,
            errorSummary: row.error_summary,
            startedAt: new Date(row.started_at).toISOString(),
            finishedAt: instant(row.finished_at),
          }
        : null,
    schedule:
      row.cron_expression && row.timezone && row.next_run_at !== null
        ? {
            cronExpression: row.cron_expression,
            timezone: row.timezone,
            enabled: row.schedule_enabled === 1,
            nextRunAt: new Date(row.next_run_at).toISOString(),
          }
        : null,
  });
}

/** 执行数据库结果的解析、转换或持久化辅助逻辑。 */
interface ChannelRow {
  readonly id: string;
  readonly company_id: string;
  readonly company_name: string;
  readonly slug: string;
  readonly channel: WebSourceChannel['channel'];
  readonly enabled: number;
  readonly support_note: string | null;
}

/** 执行数据库结果的解析、转换或持久化辅助逻辑。 */
function channelSupport(sources: readonly WebSource[]): WebSourceChannel['supportStatus'] {
  const required = sources.filter((source) => source.coverageRole === 'required');
  if (required.length === 0 || required.every((source) => source.supportStatus === 'blocked')) {
    return 'blocked';
  }
  return required.every((source) => source.supportStatus === 'supported')
    ? 'supported'
    : 'experimental';
}

/** 执行数据库结果的解析、转换或持久化辅助逻辑。 */
function channelHealth(sources: readonly WebSource[]): WebSourceChannel['healthStatus'] {
  const required = sources.filter(
    (source) => source.coverageRole === 'required' && source.effectiveEnabled,
  );
  if (required.length === 0 || required.every((source) => source.healthStatus === 'unknown')) {
    return 'unknown';
  }
  if (required.every((source) => source.healthStatus === 'healthy')) return 'healthy';
  if (required.every((source) => source.healthStatus === 'unhealthy')) return 'unhealthy';
  return 'degraded';
}

/** 为 Web 管理页提供来源目录、健康状态和同步历史查询。 */
export class SqliteWebSourceRepository implements WebSourceRepository {
  readonly #client: Database.Database;
  readonly #links = new Map<string, ChannelLinks>();
  readonly #catalog = new Map<string, FirstPartyPhysicalSourceSeed>();

  public constructor(
    client: Database.Database,
    private readonly extensionVisibility?: () => IndustrySourceVisibility,
    catalog: readonly FirstPartySourceChannelSeed[] = [],
  ) {
    this.#client = client;
    for (const { channel, sources } of catalog) {
      if (channel.links) this.#links.set(channel.id, channel.links);
      for (const entry of sources) this.#catalog.set(entry.id, entry);
    }
  }

  /** 只读取官网来源关联公司；按行业插件过滤，不按来源启停或任务历史过滤。 */
  public companyNames(): readonly string[] {
    const visibility = this.extensionVisibility?.();
    const rows = z.array(z.object({ id: z.string(), name: z.string() })).parse(
      this.#client
        .prepare(
          `SELECT DISTINCT company.id, company.name
           FROM job_sources source
           JOIN companies company ON company.id = source.company_id
           JOIN source_channels channel ON channel.id = source.channel_id
           WHERE source.source_kind = 'official'
           ORDER BY company.name`,
        )
        .all(),
    );
    return rows.filter((row) => !visibility?.blockedCompanies.has(row.id)).map((row) => row.name);
  }

  /** 单次聚合读取同一物理来源的职位，左连接让尚未入库职位的来源返回全零。 */
  public jobCounts(id: JobSourceId): WebSourceJobCounts | null {
    const visibility = this.extensionVisibility?.();
    if (visibility?.blockedSources.has(id)) return null;
    const row = this.#client
      .prepare(
        `SELECT count(job.status) AS total,
                count(*) FILTER (WHERE job.status = 'active') AS active,
                count(*) FILTER (WHERE job.status = 'stale') AS stale,
                count(*) FILTER (WHERE job.status = 'closed') AS closed
         FROM job_sources source
         LEFT JOIN jobs job ON job.source_id = source.id
         WHERE source.id = ? AND source.source_kind = 'official'
           AND source.channel_id NOT IN (SELECT value FROM json_each(?))
         GROUP BY source.id`,
      )
      .get(id, JSON.stringify([...(visibility?.blockedChannels ?? [])]));
    return row ? webSourceJobCountsSchema.parse(row) : null;
  }

  /** 执行数据库组件对外暴露的操作。 */
  public list(): readonly WebSource[] {
    return this.#readSources(this.extensionVisibility?.().blockedSources);
  }

  /** 使用调用方已取得的偏好快照投影物理来源，不改变目录存储。 */
  #readSources(blocked?: ReadonlySet<string>, companyIds?: string): readonly WebSource[] {
    const companyFilter = companyIds
      ? 'WHERE source.company_id IN (SELECT value FROM json_each(?))'
      : '';
    return (
      this.#client
        .prepare(`${selection} ${companyFilter} ORDER BY company.name, source.id`)
        .all(...(companyIds ? [companyIds] : [])) as SourceRow[]
    ).map((row) => source(row, this.#catalog, blocked));
  }

  /** 执行数据库组件对外暴露的操作。 */
  public get(id: JobSourceId): WebSource | null {
    const row = this.#client.prepare(`${selection} WHERE source.id = ?`).get(id) as
      SourceRow | undefined;
    return row ? source(row, this.#catalog, this.extensionVisibility?.().blockedSources) : null;
  }

  /** 仅修改该物理来源的开关；同值保存不触碰更新时间。 */
  public setEnabled(id: JobSourceId, enabled: boolean): void {
    this.#client
      .prepare(
        'UPDATE job_sources SET enabled = @enabled, updated_at = @now WHERE id = @id AND enabled <> @enabled',
      )
      .run({ enabled: enabled ? 1 : 0, now: Date.now(), id });
  }

  /** 为官网列表读取可见渠道；隐藏项不计入健康状态与分页。 */
  public listChannels(): readonly WebSourceChannel[] {
    return this.#readChannels(true);
  }

  /** 保存时只接受该公司当前可见的渠道和物理来源。 */
  public companyChannels(companyId: string): readonly WebSourceChannel[] {
    return this.#readChannels(true, JSON.stringify([companyId]));
  }

  /** 只统计有可见渠道的公司，停用但仍在目录中的渠道照常计入。 */
  public countVisibleCompanies(keyword = '', industryChannelIds?: readonly string[]): number {
    const filter = companyFilter(this.extensionVisibility?.(), keyword, industryChannelIds);
    return z.number().parse(
      this.#client
        .prepare(
          `SELECT count(DISTINCT channel.company_id)
           FROM source_channels channel
           ${keyword ? 'JOIN companies company ON company.id = channel.company_id' : ''}
           ${filter.where}`,
        )
        .pluck()
        .get(filter.parameters),
    );
  }

  /** 按公司稳定分页，确保同一公司的渠道不会被拆到不同页面。 */
  public listCompanyChannels(
    offset: number,
    limit: number,
    keyword = '',
    industryChannelIds?: readonly string[],
  ): readonly WebSourceChannel[] {
    const visibility = this.extensionVisibility?.();
    const filter = companyFilter(visibility, keyword, industryChannelIds);
    const ids = z.array(z.string()).parse(
      this.#client
        .prepare(
          `SELECT company.id FROM source_channels channel
           JOIN companies company ON company.id = channel.company_id
           ${filter.where}
           GROUP BY company.id
           ORDER BY company.name, company.id
           LIMIT @limit OFFSET @offset`,
        )
        .pluck()
        .all({ ...filter.parameters, limit, offset }),
    );
    return ids.length > 0 ? this.#readChannels(true, JSON.stringify(ids), visibility) : [];
  }

  /** 不读取历史，只投影至少有一个有效物理来源的渠道 ID。 */
  public listSyncableChannelIds(
    keyword = '',
    industryChannelIds?: readonly string[],
  ): readonly string[] {
    const visibility = this.extensionVisibility?.();
    const filter = companyFilter(visibility, keyword, industryChannelIds);
    return z.array(z.string()).parse(
      this.#client
        .prepare(
          `SELECT channel.id FROM source_channels channel
           JOIN companies company ON company.id = channel.company_id
           ${filter.where}
             AND channel.enabled = 1 AND company.enabled = 1
             AND EXISTS (
               SELECT 1 FROM job_sources source
               WHERE source.channel_id = channel.id AND source.enabled = 1
                 AND source.support_status <> 'blocked'
                 AND source.id NOT IN (SELECT value FROM json_each(@blockedSources))
             )
           ORDER BY company.name, company.id, channel.channel`,
        )
        .pluck()
        .all({
          ...filter.parameters,
          blockedSources: JSON.stringify([...(visibility?.blockedSources ?? [])]),
        }),
    );
  }

  /** 列表在聚合前过滤停用扩展；单条配置查询继续读取完整目录。 */
  #readChannels(
    visibleOnly: boolean,
    companyIds?: string,
    visibility = this.extensionVisibility?.(),
  ): readonly WebSourceChannel[] {
    const sourcesByChannel = new Map<string, WebSource[]>();
    for (const member of this.#readSources(visibility?.blockedSources, companyIds)) {
      if (visibleOnly && member.extensionDisabled) continue;
      const sources = sourcesByChannel.get(member.channelId) ?? [];
      sources.push(member);
      sourcesByChannel.set(member.channelId, sources);
    }
    const rows = this.#client
      .prepare(
        `SELECT channel.id, channel.company_id, company.name AS company_name,
                channel.slug, channel.channel, channel.enabled, channel.support_note
         FROM source_channels channel
         JOIN companies company ON company.id = channel.company_id
         ${companyIds ? 'WHERE company.id IN (SELECT value FROM json_each(?))' : ''}
         ORDER BY company.name, company.id, channel.channel`,
      )
      .all(...(companyIds ? [companyIds] : [])) as ChannelRow[];
    const visibleRows = visibleOnly
      ? rows.filter((row) => !visibility?.blockedChannels.has(row.id))
      : rows;
    const now = Date.now();
    return visibleRows.map((row) => {
      const sources = sourcesByChannel.get(row.id) ?? [];
      const links = Object.values(this.#links.get(row.id) ?? {}).filter(
        (link) => Date.parse(link.expiresAt) > now,
      );
      return {
        ...(links.length ? { links } : {}),
        id: row.id,
        companyId: row.company_id,
        companyName: row.company_name,
        slug: row.slug,
        channel: row.channel,
        enabled: row.enabled === 1,
        // 与批量同步资格一致，空渠道及没有可执行成员的渠道均无效。
        effectiveEnabled: sources.some((source) => source.effectiveEnabled),
        supportNote: row.support_note,
        supportStatus: channelSupport(sources),
        healthStatus: channelHealth(sources),
        sources,
      };
    });
  }

  /** 执行数据库组件对外暴露的操作。 */
  public getChannel(id: Parameters<WebSourceRepository['getChannel']>[0]): WebSourceChannel | null {
    return this.#readChannels(false).find((channel) => channel.id === id) ?? null;
  }

  /** 和全局招聘类型复用同一个渠道投影，保留手动选择。 */
  public setChannelEnabled(
    id: Parameters<WebSourceRepository['setChannelEnabled']>[0],
    enabled: boolean,
  ): void {
    new SqliteSettingsStore(this.#client).setChannelEnabled(id, enabled, utcInstant(Date.now()));
  }
}
