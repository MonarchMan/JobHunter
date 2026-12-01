import type { SqliteDatabaseHandle } from '@jobhunter/common/persistence/connection';
import { utcInstant } from '@jobhunter/common/domain';
import { SqliteRecruitmentDashboardReader } from '@jobhunter/recruitment/persistence/dashboard-reader';
import { SqliteMatchingDashboardReader } from '@jobhunter/matching/persistence/dashboard-reader';
import { SqliteProfileIdentityReader } from '@jobhunter/user/persistence/profile-identity-reader';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { DashboardSnapshotReader } from './read-model.js';
import type { DashboardReadModel } from './query-service.js';

/** 首页所需查询适配器的入口装配；模块之间只传递公开查询能力。 */
export function createDashboardReadModel(
  client: SqliteDatabaseHandle['client'],
): DashboardReadModel {
  const profiles = new SqliteProfileIdentityReader(client);
  const tasks = new SqliteTaskRepository(client);
  const reader = new DashboardSnapshotReader(
    new SqliteRecruitmentDashboardReader(client),
    new SqliteMatchingDashboardReader(client, profiles),
    profiles,
    { summary: () => tasks.summary(utcInstant(Date.now())) },
  );
  // 1、计数、排序和补齐卡片读取同一 SQLite 快照，避免后台同步期间混用两轮数据。
  const read = client.transaction(() => reader.snapshot());
  return { snapshot: () => read.deferred() };
}
