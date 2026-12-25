import type { UtcInstant } from '@jobhunter/common/domain';
import { z } from 'zod';
import type { SourceSyncChannel } from '@jobhunter/recruitment/ports/source-management';
export type { SourceSyncChannel } from '@jobhunter/recruitment/ports/source-management';

/** 当前来源同步渠道的设置键。 */
export const SOURCE_SYNC_CHANNEL_SETTING_KEY = 'sources.activeChannel' as const;
/** 官网同步偏好。没有显式启用分类过滤时读取当前渠道全部列表。 */
export const sourceSyncSettingSchema = z
  .object({
    channel: z.enum(['intern', 'campus', 'social']),
    categoryFilterEnabled: z.boolean().default(false),
  })
  .strict();
/** 自动同步计划的设置键。 */
export const SOURCE_AUTOMATION_SETTING_KEY = 'sources.automation' as const;
/** 独立来源同步计划，随全局同步计划变化清空。 */
export const SOURCE_SCHEDULE_OVERRIDES_KEY = 'sources.scheduleOverrides' as const;
/** 独立采集参数按物理来源存储。未设置的字段跟随全局间隔或官网页长。 */
export const SOURCE_COLLECTION_OVERRIDES_KEY = 'sources.collectionOverrides' as const;
export const sourceCollectionSchema = z
  .object({
    requestIntervalMs: z.number().int().min(0).max(60_000).optional(),
    pageSize: z.number().int().positive().max(1000).optional(),
  })
  .strict();
export const sourceCollectionOverridesSchema = z.record(z.uuid(), sourceCollectionSchema);
export type SourceCollectionOverrides = z.infer<typeof sourceCollectionOverridesSchema>;
/** 自动匹配行为的设置键。 */
export const MATCHING_AUTOMATION_SETTING_KEY = 'matching.automaticOutputs' as const;
/** 同步后独立选择的三个输出。 */
export const matchingAutomationSettingSchema = z
  .object({ rulesEnabled: z.boolean(), modelEnabled: z.boolean(), adviceEnabled: z.boolean() })
  .strict();
/** 职位列表默认视图的设置键。 */
export const JOB_LIST_PREFERENCES_SETTING_KEY = 'ui.jobListPreferences' as const;
/** AI 会话显示偏好的设置键。 */
export const AI_CONVERSATION_PREFERENCES_SETTING_KEY = 'ui.aiConversations' as const;

/** 应用层使用的类型约束。 */
export type ApplicationSettingKey =
  | typeof SOURCE_COLLECTION_OVERRIDES_KEY
  | typeof SOURCE_SCHEDULE_OVERRIDES_KEY
  | typeof SOURCE_SYNC_CHANNEL_SETTING_KEY
  | typeof SOURCE_AUTOMATION_SETTING_KEY
  | typeof MATCHING_AUTOMATION_SETTING_KEY
  | typeof JOB_LIST_PREFERENCES_SETTING_KEY
  | typeof AI_CONVERSATION_PREFERENCES_SETTING_KEY;

/** 应用层数据结构或端口契约。 */
export interface ApplicationSettingsRepository {
  get(key: ApplicationSettingKey): unknown;
  set(key: ApplicationSettingKey, value: unknown, updatedAt: UtcInstant): void;
  setSourceSyncChannel(
    channel: SourceSyncChannel,
    updatedAt: UtcInstant,
    categoryFilterEnabled?: boolean,
  ): void;
}
