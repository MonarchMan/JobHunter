import type { SqliteDatabaseHandle } from '@jobhunter/common/persistence/connection';
import { SqliteRuntimeReferenceReader } from '@jobhunter/common/persistence/runtime-reference-reader';
import type { ResourceReferenceReader } from '@jobhunter/common/resource-references';
import type { CleanupInputs } from '@jobhunter/common/task-cleanup';
import { SqliteProfileDerivedDataManager } from '@jobhunter/matching/persistence/profile-derived-data-manager';
import { SqliteMatchingResourceReferenceReader } from '@jobhunter/matching/persistence/resource-reference-reader';
import { SqliteRecruitmentCleanupParticipant } from '@jobhunter/recruitment/persistence/cleanup-participant';
import { SqliteUserAgentReferenceReader } from '@jobhunter/user/persistence/agent-reference-reader';
import { SqliteUserResourceReferenceReader } from '@jobhunter/user/persistence/resource-reference-reader';

/** 设置页预览和后台清理使用相同的业务候选与 Agent 运行保护规则。 */
export function cleanupParticipants(client: SqliteDatabaseHandle['client']): CleanupInputs {
  return {
    participants: [new SqliteRecruitmentCleanupParticipant(client)],
    references: [
      new SqliteUserAgentReferenceReader(client),
      new SqliteProfileDerivedDataManager(client),
    ],
  };
}

/** 平台职位在预览和实际删除前均检查运行、用户和匹配模块的引用。 */
export function platformRetentionReferences(
  client: SqliteDatabaseHandle['client'],
): readonly ResourceReferenceReader[] {
  return [
    new SqliteRuntimeReferenceReader(client),
    new SqliteUserResourceReferenceReader(client),
    new SqliteMatchingResourceReferenceReader(client),
  ];
}
