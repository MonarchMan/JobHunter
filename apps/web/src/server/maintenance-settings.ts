import type { SqliteDatabaseHandle } from '@jobhunter/common/persistence/connection';
import {
  cleanupPolicySchema,
  defaultCleanupPolicy,
  type CleanupTaskPolicy,
} from '@jobhunter/common/operations/cleanup-handler';
import type { ScheduleService } from '@jobhunter/common/tasks';
import { utcInstant } from '@jobhunter/common/domain';
import { SqliteSettingsStore } from '@jobhunter/recruitment/persistence/settings';

/** 设置页维护策略端口；实现只在组合根接触数据库与计划所有者。 */
export interface MaintenanceSettingsService {
  cleanupPolicy(): CleanupTaskPolicy;
  updateCleanupPolicy(input: unknown): CleanupTaskPolicy;
}

/** 保存系统清理策略并原位更新每周计划，避免手动与定时清理采用不同保留天数。 */
export function createMaintenanceSettingsService(
  client: SqliteDatabaseHandle['client'],
  schedules: Pick<ScheduleService, 'list' | 'upsert'>,
): MaintenanceSettingsService {
  const settings = new SqliteSettingsStore(client);
  return {
    cleanupPolicy() {
      return cleanupPolicySchema.parse(settings.get('cleanup.policy') ?? defaultCleanupPolicy);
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
