import type { SqliteDatabaseHandle } from '@jobhunter/common/persistence/connection';
import {
  cleanupPolicySchema,
  defaultCleanupPolicy,
  type CleanupTaskPolicy,
} from '@jobhunter/common/operations/cleanup-handler';
import type { ScheduleService } from '@jobhunter/common/tasks';
import type { CleanupOperationPlan } from '@jobhunter/common/operations/cleanup-service';
import { createCleanupService } from '@jobhunter/common/task-cleanup';
import { utcInstant } from '@jobhunter/common/domain';
import { SqliteSettingsStore } from '@jobhunter/recruitment/persistence/settings';
import { SqlitePlatformRetentionRepository } from '@jobhunter/recruitment/persistence/platform-retention-repository';
import {
  previewPlatformRetention,
  type PlatformRetentionResult,
} from '@jobhunter/recruitment/platform-application/platform-retention';
import { cleanupParticipants, platformRetentionReferences } from './maintenance-participants.js';

/** 设置页维护策略端口；实现只在组合根接触数据库与计划所有者。 */
export interface MaintenanceSettingsService {
  cleanupPolicy(): CleanupTaskPolicy;
  previewCleanup(policy: CleanupTaskPolicy): Promise<CleanupOperationPlan>;
  previewRetention(policy: PlatformRetentionResult['policy']): PlatformRetentionResult;
  updateCleanupPolicy(input: unknown): CleanupTaskPolicy;
}

/** 保存系统清理策略并原位更新每周计划，避免手动与定时清理采用不同保留天数。 */
export function createMaintenanceSettingsService(
  client: SqliteDatabaseHandle['client'],
  schedules: Pick<ScheduleService, 'list' | 'upsert'>,
  dataRoot: string,
): MaintenanceSettingsService {
  const settings = new SqliteSettingsStore(client);
  return {
    cleanupPolicy() {
      return cleanupPolicySchema.parse(settings.get('cleanup.policy') ?? defaultCleanupPolicy);
    },
    previewCleanup(policy) {
      return createCleanupService(client, dataRoot, cleanupParticipants(client)).plan(policy);
    },
    previewRetention(policy) {
      const repository = new SqlitePlatformRetentionRepository(
        client,
        platformRetentionReferences(client),
      );
      return previewPlatformRetention(repository, policy, Date.now());
    },
    updateCleanupPolicy(input) {
      const policy = cleanupPolicySchema.parse(input);
      client.transaction(() => {
        settings.set('cleanup.policy', policy, utcInstant(Date.now()));
        const current = schedules
          .list('maintenance.cleanup:')
          .find((item) => item.scheduleKey === 'maintenance.cleanup:weekly');
        schedules.upsert({
          id: current?.id ?? '018f0000-0000-7000-8000-000000000401',
          scheduleKey: 'maintenance.cleanup:weekly',
          taskType: 'maintenance.cleanup',
          payload: policy,
          cronExpression: current?.cronExpression ?? '0 4 * * 0',
          timezone: current?.timezone ?? 'Asia/Shanghai',
          enabled: current?.enabled ?? true,
        });
      })();
      return policy;
    },
  };
}
