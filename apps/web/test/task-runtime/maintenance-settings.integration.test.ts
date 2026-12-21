import { expect, it } from 'vitest';
import { SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import {
  createCleanupTaskHandler,
  defaultCleanupPolicy,
} from '@jobhunter/common/operations/cleanup-handler';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { HandlerRegistry, ScheduleService } from '@jobhunter/common/tasks';
import { createMaintenanceSettingsService } from '../../src/server/maintenance-settings.js';

it('persists one cleanup policy for manual settings and the weekly schedule', async () => {
  const root = await createTemporaryDataRoot('maintenance-settings-');
  const database = openSqliteDatabase({ dataRoot: root.path });
  try {
    const registry = new HandlerRegistry();
    registry.register(createCleanupTaskHandler({ unavailable: true }));
    const queue = SqliteTaskRepository.forRegistry(database.client, registry);
    const schedules = new ScheduleService(
      { queue, clock: { now: () => utcInstant(1000) }, ids: new SystemIdGenerator() },
      registry,
    );
    const service = createMaintenanceSettingsService(database.client, schedules);
    expect(service.cleanupPolicy()).toEqual(defaultCleanupPolicy);
    const policy = { sourceDetailsDays: 10, observationsDays: 20, failedAgentRunsDays: 30 };
    expect(service.updateCleanupPolicy(policy)).toEqual(policy);
    expect(service.cleanupPolicy()).toEqual(policy);
    expect(schedules.list('maintenance.cleanup:')).toHaveLength(1);
    expect(schedules.list('maintenance.cleanup:')[0]).toMatchObject({
      scheduleKey: 'maintenance.cleanup:weekly',
      cronExpression: '0 4 * * 0',
      payload: policy,
    });
  } finally {
    database.close();
    await root.cleanup();
  }
});
