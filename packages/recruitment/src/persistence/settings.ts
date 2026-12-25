import { canonicalJson, type SourceChannelId, type UtcInstant } from '@jobhunter/common/domain';
import type Database from 'better-sqlite3';
import { activationSchema, extensionPreferenceKey } from '../contracts/extensions.js';
import { z } from 'zod';
import { platformRetentionStateSchema } from '../platform/application/platform-retention.js';
import { PersistenceError } from '@jobhunter/common/persistence/errors';
import { cleanupPolicySchema } from '@jobhunter/common/operations/cleanup-handler';
import { sourceScheduleOverridesSchema } from '../settings/source-schedule.js';
import {
  AI_CONVERSATION_PREFERENCES_SETTING_KEY,
  MATCHING_AUTOMATION_SETTING_KEY,
  SOURCE_SYNC_CHANNEL_SETTING_KEY,
  SOURCE_COLLECTION_OVERRIDES_KEY,
  sourceCollectionOverridesSchema,
  matchingAutomationSettingSchema,
  sourceSyncSettingSchema,
  type SourceSyncChannel,
} from '../ports/settings.js';

const disabledChannelsKey = 'sources.disabledChannels';
const disabledChannelsSchema = z.array(z.uuid());

/** 数据库查询结果对应的行结构。 */
export interface SettingDefinition<TValue> {
  readonly key: string;
  readonly schemaVersion: string;
  readonly schema: z.ZodType<TValue>;
}

/** 注册并解析所有应用设置定义。 */
export class SettingsRegistry {
  readonly #definitions: ReadonlyMap<string, SettingDefinition<unknown>>;

  public constructor(definitions: readonly SettingDefinition<unknown>[]) {
    const entries = definitions.map((definition) => [definition.key, definition] as const);
    if (new Set(entries.map(([key]) => key)).size !== entries.length) {
      throw new PersistenceError(
        'SETTING_NOT_ALLOWED',
        'Setting registry contains duplicate keys.',
      );
    }
    this.#definitions = new Map(entries);
  }

  /** 执行数据库组件对外暴露的操作。 */
  public parse(
    key: string,
    value: unknown,
  ): { readonly schemaVersion: string; readonly value: unknown } {
    const definition = this.#definitions.get(key);
    if (!definition) {
      throw new PersistenceError('SETTING_NOT_ALLOWED', `Setting key is not allowlisted: ${key}`);
    }
    return { schemaVersion: definition.schemaVersion, value: definition.schema.parse(value) };
  }

  /** 执行数据库组件对外暴露的操作。 */
  public definition(key: string): SettingDefinition<unknown> | undefined {
    return this.#definitions.get(key);
  }
}

/** 系统默认设置注册表。 */
export const defaultSettingsRegistry = new SettingsRegistry([
  { key: 'cleanup.policy', schemaVersion: '1', schema: cleanupPolicySchema },
  { key: extensionPreferenceKey, schemaVersion: '1', schema: activationSchema },
  { key: 'sources.scheduleOverrides', schemaVersion: '1', schema: sourceScheduleOverridesSchema },
  {
    key: SOURCE_COLLECTION_OVERRIDES_KEY,
    schemaVersion: '1',
    schema: sourceCollectionOverridesSchema,
  },
  { key: 'platform.retention', schemaVersion: '1', schema: platformRetentionStateSchema },
  {
    key: 'ui.jobList',
    schemaVersion: '1',
    schema: z
      .object({
        pageSize: z.number().int().min(10).max(200),
        sort: z.enum(['updated_desc', 'published_desc', 'score_desc']),
      })
      .strict(),
  },
  {
    key: 'retention.policy',
    schemaVersion: '1',
    schema: z
      .object({
        observationsDays: z.number().int().min(30).max(3_650),
        rawArtifactsDays: z.number().int().min(7).max(3_650),
      })
      .strict(),
  },
  { key: SOURCE_SYNC_CHANNEL_SETTING_KEY, schemaVersion: '1', schema: sourceSyncSettingSchema },
  { key: disabledChannelsKey, schemaVersion: '1', schema: disabledChannelsSchema },
  {
    key: 'sources.automation',
    schemaVersion: '1',
    schema: z
      .object({
        enabled: z.boolean(),
        frequency: z.enum(['daily', 'weekly']),
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      })
      .strict(),
  },
  {
    key: MATCHING_AUTOMATION_SETTING_KEY,
    schemaVersion: '1',
    schema: matchingAutomationSettingSchema,
  },
  {
    key: 'ui.jobListPreferences',
    schemaVersion: '1',
    schema: z
      .object({
        defaultSort: z.enum(['updated_desc', 'published_desc', 'score_desc']),
        rememberFilters: z.boolean(),
      })
      .strict(),
  },
  {
    key: AI_CONVERSATION_PREFERENCES_SETTING_KEY,
    schemaVersion: '1',
    schema: z.object({ streamOutput: z.boolean() }).strict(),
  },
]);

/** 数据库查询结果对应的行结构。 */
interface SettingRow {
  readonly value_json: string;
  readonly schema_version: string;
}

/** 使用 application_settings 表读写强类型设置。 */
export class SqliteSettingsStore {
  readonly #client: Database.Database;
  readonly #registry: SettingsRegistry;

  public constructor(client: Database.Database, registry = defaultSettingsRegistry) {
    this.#client = client;
    this.#registry = registry;
  }

  /** 执行数据库组件对外暴露的操作。 */
  public set(key: string, value: unknown, updatedAt: UtcInstant): void {
    const parsed = this.#registry.parse(key, value);
    this.#client
      .prepare(
        `INSERT INTO application_settings (key, value_json, schema_version, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           schema_version = excluded.schema_version,
           updated_at = excluded.updated_at
         WHERE application_settings.value_json IS NOT excluded.value_json
            OR application_settings.schema_version IS NOT excluded.schema_version`,
      )
      .run(key, canonicalJson(parsed.value), parsed.schemaVersion, updatedAt);
  }

  /** 执行数据库组件对外暴露的操作。 */
  public get(key: string): unknown {
    const definition = this.#registry.definition(key);
    if (!definition) {
      throw new PersistenceError('SETTING_NOT_ALLOWED', `Setting key is not allowlisted: ${key}`);
    }
    const row = this.#client
      .prepare('SELECT value_json, schema_version FROM application_settings WHERE key = ?')
      .get(key) as SettingRow | undefined;
    if (!row) return null;
    if (row.schema_version !== definition.schemaVersion) {
      throw new PersistenceError(
        'SETTING_NOT_ALLOWED',
        `Unsupported stored schema for setting: ${key}`,
      );
    }
    return definition.schema.parse(JSON.parse(row.value_json) as unknown);
  }

  /** 在目录更新或首次应用招聘类型的写事务内，从原活动类型提取仍可辨认的手动停用。 */
  public initializeChannelPreferences(updatedAt: UtcInstant): void {
    if (this.get(disabledChannelsKey) !== null) return;
    // 原对账同时写入类型和所有渠道；此后被停用的渠道须在当时已有入口。
    // 健康检查也会更新物理来源，故只以来源的创建时间判定是否为新入口。
    const disabled = this.#client
      .prepare(
        `SELECT channel.id FROM source_channels channel
         JOIN application_settings previous ON previous.key = ?
         WHERE channel.channel = json_extract(previous.value_json, '$.channel')
           AND channel.enabled = 0 AND channel.created_at <= previous.updated_at
           AND channel.updated_at > previous.updated_at
           AND EXISTS (
             SELECT 1 FROM job_sources source
             WHERE source.channel_id = channel.id AND source.support_status = 'supported'
               AND source.created_at <= previous.updated_at
           )
         ORDER BY channel.id`,
      )
      .pluck()
      .all(SOURCE_SYNC_CHANNEL_SETTING_KEY);
    this.set(disabledChannelsKey, disabled, updatedAt);
  }

  /** 系统切换招聘类型时不写手动偏好，只有明确的渠道开关操作才能增删 UUID。 */
  public setChannelEnabled(id: SourceChannelId, enabled: boolean, updatedAt: UtcInstant): void {
    this.#client
      .transaction(() => {
        const { channel } = sourceSyncSettingSchema.parse(
          this.get(SOURCE_SYNC_CHANNEL_SETTING_KEY) ?? { channel: 'intern' },
        );
        const row = this.#client
          .prepare('SELECT channel FROM source_channels WHERE id = ?')
          .get(id) as { channel: SourceSyncChannel } | undefined;
        if (!row) throw new TypeError('Source channel not found.');
        if (enabled && row.channel !== channel)
          throw new TypeError('请先在设置中切换同步招聘渠道。');
        this.initializeChannelPreferences(updatedAt);
        const disabled = new Set(disabledChannelsSchema.parse(this.get(disabledChannelsKey)));
        const wasEnabled = !disabled.has(id);
        if (wasEnabled === enabled) return;
        if (enabled) disabled.delete(id);
        else disabled.add(id);
        this.set(disabledChannelsKey, [...disabled].sort(), updatedAt);
        this.#applyChannels(channel, updatedAt);
      })
      .immediate();
  }

  /** 根据当前招聘类型、可用入口及用户偏好更新有效开关，不从系统停用结果反推用户意图。 */
  #applyChannels(channel: SourceSyncChannel, updatedAt: UtcInstant): void {
    const disabled = this.get(disabledChannelsKey);
    this.#client
      .prepare(
        `WITH desired AS MATERIALIZED (
           SELECT id, channel = ? AND id NOT IN (SELECT value FROM json_each(?))
             AND EXISTS (
               SELECT 1 FROM job_sources source
               WHERE source.channel_id = source_channels.id AND source.support_status = 'supported'
             ) AS enabled
           FROM source_channels
         )
         UPDATE source_channels SET enabled = desired.enabled, updated_at = ?
         FROM desired
         WHERE source_channels.id = desired.id AND source_channels.enabled <> desired.enabled`,
      )
      .run(channel, JSON.stringify(disabled), updatedAt);
  }

  /** 在计划对账事务内应用招聘类型，同时停止不再适用的任务。 */
  public setSourceSyncChannel(
    channel: SourceSyncChannel,
    updatedAt: UtcInstant,
    categoryFilterEnabled?: boolean,
  ): void {
    const apply = this.#client.transaction(() => {
      // CLI 可直接操作已有数据库，未必经过目录播种。
      this.initializeChannelPreferences(updatedAt);
      // 启动对账和仅切换渠道的调用保留已有偏好。
      const enabled =
        categoryFilterEnabled ??
        sourceSyncSettingSchema.parse(this.get(SOURCE_SYNC_CHANNEL_SETTING_KEY) ?? { channel })
          .categoryFilterEnabled;
      this.set(
        SOURCE_SYNC_CHANNEL_SETTING_KEY,
        { channel, categoryFilterEnabled: enabled },
        updatedAt,
      );
      this.#applyChannels(channel, updatedAt);
      // 计划只能由读取扩展偏好和来源独立设置的对账启用；这里先停用不再适用的计划。
      this.#client
        .prepare(
          `UPDATE application_settings
           SET value_json = json_set(value_json, '$.enabled', 0, '$.updated_at', ?),
           updated_at = ?
           WHERE key GLOB 'task.periodic:*'
             AND json_extract(value_json, '$.task_type') = 'source.sync'
             AND json_extract(value_json, '$.enabled') = 1
             AND NOT EXISTS (
             SELECT 1 FROM job_sources source
             JOIN source_channels selected ON selected.id = source.channel_id
             WHERE application_settings.key = 'task.periodic:source.sync:' || source.id
               AND selected.channel = ?
               AND selected.enabled = 1
               AND source.enabled = 1
               AND source.support_status = 'supported'
           )`,
        )
        .run(updatedAt, updatedAt, channel);
      // 已完成的来源只需继续评分；与重试准入一致，仅撤销仍要采集旧渠道的任务。
      this.#client
        .prepare(
          `UPDATE tasks
           SET status = 'cancelled', error_category = 'cancelled',
               error_summary = 'The selected recruitment channel changed.', finished_at = ?
           WHERE task_type = 'source.sync' AND status = 'pending'
             AND EXISTS (
               SELECT 1 FROM job_sources source
               JOIN source_channels previous ON previous.id = source.channel_id
               WHERE (
                 source.id = json_extract(tasks.private_state, '$.sourceId')
                 OR source.id IN (SELECT value FROM json_each(tasks.private_state, '$.sourceIds'))
               )
                 AND previous.channel != ?
                 AND NOT EXISTS (
                   SELECT 1 FROM json_each(tasks.private_state, '$.resume.runs') completed
                   WHERE completed.type = 'object'
                     AND json_extract(completed.value, '$.sourceId') = source.id
                 )
             )`,
        )
        .run(updatedAt, channel);
    });
    apply.immediate();
  }
}
