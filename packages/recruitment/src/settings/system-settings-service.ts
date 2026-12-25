import type { Clock } from '@jobhunter/common/domain';
import { z } from 'zod';
import { validateScheduleTiming } from '@jobhunter/common/tasks';
import {
  sourceScheduleSchema,
  sourceScheduleOverridesSchema,
  type SourceScheduleOverride,
} from './source-schedule.js';
import {
  AI_CONVERSATION_PREFERENCES_SETTING_KEY,
  JOB_LIST_PREFERENCES_SETTING_KEY,
  MATCHING_AUTOMATION_SETTING_KEY,
  SOURCE_AUTOMATION_SETTING_KEY,
  SOURCE_SCHEDULE_OVERRIDES_KEY,
  SOURCE_COLLECTION_OVERRIDES_KEY,
  sourceCollectionOverridesSchema,
  type SourceCollectionOverrides,
  SOURCE_SYNC_CHANNEL_SETTING_KEY,
  matchingAutomationSettingSchema,
  sourceSyncSettingSchema,
  type ApplicationSettingsRepository,
  type SourceSyncChannel,
} from '../ports/settings.js';

export { sourceSyncSettingSchema };
export type SourceSyncSetting = z.infer<typeof sourceSyncSettingSchema>;
export const sourceAutomationSettingSchema = z
  .object({
    enabled: z.boolean(),
    frequency: z.enum(['daily', 'weekly']),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  })
  .strict();
export const jobListPreferencesSettingSchema = z
  .object({
    defaultSort: z.enum(['updated_desc', 'published_desc', 'score_desc']),
    rememberFilters: z.boolean(),
  })
  .strict();
export const aiConversationPreferencesSettingSchema = z
  .object({ streamOutput: z.boolean() })
  .strict();

/** 应用层数据结构或端口契约。 */
export interface SystemSettings {
  readonly analysisModelAvailable: boolean;
  readonly sourceSync: SourceSyncSetting;
  readonly sourceAutomation: z.infer<typeof sourceAutomationSettingSchema>;
  readonly matchingAutomation: z.infer<typeof matchingAutomationSettingSchema>;
  readonly jobListPreferences: z.infer<typeof jobListPreferencesSettingSchema>;
  readonly aiConversations: z.infer<typeof aiConversationPreferencesSettingSchema>;
}

/** 应用层数据结构或端口契约。 */
export interface SystemSettingsMutation {
  readonly sourceSyncChannel: SourceSyncChannel;
  readonly sourceCategoryFilterEnabled: boolean;
  readonly sourceAutomationEnabled: boolean;
  readonly sourceAutomationFrequency: 'daily' | 'weekly';
  readonly sourceAutomationTime: string;
  readonly automaticRuleScoringEnabled: boolean;
  readonly automaticModelScoringEnabled: boolean;
  readonly automaticAdviceEnabled: boolean;
  readonly defaultJobSort: 'updated_desc' | 'published_desc' | 'score_desc';
  readonly rememberJobFilters: boolean;
  readonly aiStreamOutputEnabled: boolean;
}

const defaultSourceSyncSetting: SourceSyncSetting = {
  channel: 'intern',
  categoryFilterEnabled: false,
};
const defaultSourceAutomationSetting = {
  enabled: true,
  frequency: 'daily',
  time: '03:00',
} as const;
const defaultMatchingAutomationSetting = {
  rulesEnabled: true,
  modelEnabled: true,
  adviceEnabled: false,
} as const;
const defaultJobListPreferencesSetting = {
  defaultSort: 'published_desc',
  rememberFilters: false,
} as const;
const defaultAiConversationPreferencesSetting = { streamOutput: true } as const;

/** 尝试启用依赖模型的自动输出时返回可操作的配置错误。 */
export class AnalysisModelRequiredError extends Error {
  public constructor() {
    super('请先配置职位分析模型。');
    this.name = 'AnalysisModelRequiredError';
  }
}

/** 管理工作流偏好，并根据宿主模型配置计算有效输出。 */
export class SystemSettingsService {
  readonly #repository: ApplicationSettingsRepository;
  readonly #clock: Clock;
  readonly #analysisModelAvailable: boolean;

  public constructor(input: {
    readonly repository: ApplicationSettingsRepository;
    readonly clock: Clock;
    readonly analysisModelAvailable?: boolean;
  }) {
    this.#repository = input.repository;
    this.#clock = input.clock;
    this.#analysisModelAvailable = input.analysisModelAvailable ?? false;
  }

  /** 读取并解析当前系统设置。 */
  public get(): SystemSettings {
    const storedSourceSync = this.#repository.get(SOURCE_SYNC_CHANNEL_SETTING_KEY);
    const storedSourceAutomation = this.#repository.get(SOURCE_AUTOMATION_SETTING_KEY);
    const storedMatchingAutomation = this.#repository.get(MATCHING_AUTOMATION_SETTING_KEY);
    const storedJobListPreferences = this.#repository.get(JOB_LIST_PREFERENCES_SETTING_KEY);
    const storedAiConversations = this.#repository.get(AI_CONVERSATION_PREFERENCES_SETTING_KEY);
    const matchingAutomation = matchingAutomationSettingSchema.parse(
      storedMatchingAutomation ?? defaultMatchingAutomationSetting,
    );
    return {
      analysisModelAvailable: this.#analysisModelAvailable,
      sourceSync:
        storedSourceSync === null
          ? defaultSourceSyncSetting
          : sourceSyncSettingSchema.parse(storedSourceSync),
      sourceAutomation:
        storedSourceAutomation === null
          ? defaultSourceAutomationSetting
          : sourceAutomationSettingSchema.parse(storedSourceAutomation),
      matchingAutomation: {
        rulesEnabled: matchingAutomation.rulesEnabled,
        modelEnabled: this.#analysisModelAvailable && matchingAutomation.modelEnabled,
        adviceEnabled: this.#analysisModelAvailable && matchingAutomation.adviceEnabled,
      },
      jobListPreferences:
        storedJobListPreferences === null
          ? defaultJobListPreferencesSetting
          : jobListPreferencesSettingSchema.parse(storedJobListPreferences),
      aiConversations:
        storedAiConversations === null
          ? defaultAiConversationPreferencesSetting
          : aiConversationPreferencesSettingSchema.parse(storedAiConversations),
    };
  }

  /** 读取持久覆盖项，缺失记录表示全部沿用全局。 */
  public sourceScheduleOverrides(): Record<string, SourceScheduleOverride> {
    return sourceScheduleOverridesSchema.parse(
      this.#repository.get(SOURCE_SCHEDULE_OVERRIDES_KEY) ?? {},
    );
  }

  /** 采集参数独立于计划，不随全局同步时间变化而重置。 */
  public sourceCollectionOverrides(): SourceCollectionOverrides {
    return sourceCollectionOverridesSchema.parse(
      this.#repository.get(SOURCE_COLLECTION_OVERRIDES_KEY) ?? {},
    );
  }

  /** 在来源变更事务中合并本次提交的来源。空配置恢复继承，其他公司保持原样。 */
  public setSourceCollection(changes: SourceCollectionOverrides): void {
    const overrides = new Map(Object.entries(this.sourceCollectionOverrides()));
    for (const [id, value] of Object.entries(sourceCollectionOverridesSchema.parse(changes))) {
      if (value.pageSize === undefined && value.requestIntervalMs === undefined)
        overrides.delete(id);
      else overrides.set(id, value);
    }
    this.#repository.set(
      SOURCE_COLLECTION_OVERRIDES_KEY,
      Object.fromEntries(overrides),
      this.#clock.now(),
    );
  }

  /** 同一渠道的成员共用一个覆盖项。显式保存才移除旧入口设置，恢复时不再回退到旧值。 */
  public setChannelSchedule(
    channel: { id: string; sources: readonly { id: string }[] },
    value: SourceScheduleOverride | null,
  ): void {
    const overrides = new Map(Object.entries(this.sourceScheduleOverrides()));
    for (const member of channel.sources) overrides.delete(member.id);
    if (value) {
      const parsed = sourceScheduleSchema.parse(value);
      validateScheduleTiming(parsed.cronExpression, parsed.timezone);
      overrides.set(channel.id, parsed);
    } else {
      overrides.delete(channel.id);
    }
    this.#repository.set(
      SOURCE_SCHEDULE_OVERRIDES_KEY,
      Object.fromEntries(overrides),
      this.#clock.now(),
    );
  }

  /** 校验并写入设置变更。 */
  public update(mutation: SystemSettingsMutation): SystemSettings {
    const matching = matchingAutomationSettingSchema.parse({
      rulesEnabled: mutation.automaticRuleScoringEnabled,
      modelEnabled: mutation.automaticModelScoringEnabled,
      adviceEnabled: mutation.automaticAdviceEnabled,
    });
    if ((matching.modelEnabled || matching.adviceEnabled) && !this.#analysisModelAvailable)
      throw new AnalysisModelRequiredError();
    const previous = this.get().sourceAutomation;
    const next = sourceAutomationSettingSchema.parse({
      enabled: mutation.sourceAutomationEnabled,
      frequency: mutation.sourceAutomationFrequency,
      time: mutation.sourceAutomationTime,
    });
    // 只有同步开关、频率或时间真正变化才覆盖独立计划；其他偏好不影响来源时间。
    if (
      previous.enabled !== next.enabled ||
      previous.frequency !== next.frequency ||
      previous.time !== next.time
    ) {
      this.#repository.set(SOURCE_SCHEDULE_OVERRIDES_KEY, {}, this.#clock.now());
    }
    // 1、读取现值；2、应用变更；3、写入设置；4、返回规范化结果。
    this.#repository.setSourceSyncChannel(
      mutation.sourceSyncChannel,
      this.#clock.now(),
      mutation.sourceCategoryFilterEnabled,
    );
    this.#repository.set(
      SOURCE_AUTOMATION_SETTING_KEY,
      sourceAutomationSettingSchema.parse({
        enabled: mutation.sourceAutomationEnabled,
        frequency: mutation.sourceAutomationFrequency,
        time: mutation.sourceAutomationTime,
      }),
      this.#clock.now(),
    );
    this.#repository.set(MATCHING_AUTOMATION_SETTING_KEY, matching, this.#clock.now());
    this.#repository.set(
      JOB_LIST_PREFERENCES_SETTING_KEY,
      jobListPreferencesSettingSchema.parse({
        defaultSort: mutation.defaultJobSort,
        rememberFilters: mutation.rememberJobFilters,
      }),
      this.#clock.now(),
    );
    this.#repository.set(
      AI_CONVERSATION_PREFERENCES_SETTING_KEY,
      aiConversationPreferencesSettingSchema.parse({
        streamOutput: mutation.aiStreamOutputEnabled,
      }),
      this.#clock.now(),
    );
    return this.get();
  }

  /** 执行应用组件对外暴露的操作。 */
  public applySourceSyncChannelSelection(): SystemSettings {
    const settings = this.get();
    this.#repository.setSourceSyncChannel(settings.sourceSync.channel, this.#clock.now());
    return this.get();
  }
}
