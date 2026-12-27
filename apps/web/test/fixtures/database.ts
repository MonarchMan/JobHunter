import { onTestFinished } from 'vitest';
import {
  openSqliteDatabase,
  type SqliteDatabaseHandle,
} from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { parseContentHash, parseId, utcInstant } from '@jobhunter/common/domain';
import { SqliteProfileDerivedDataManager } from '@jobhunter/matching/persistence/profile-derived-data-manager';
import { SqliteCandidateProfileRepository } from '@jobhunter/user/persistence';
import { makeCandidateProfile } from '@jobhunter/user/testing';

/** 每个用例使用独立 SQLite，测试抛错也先释放连接再删除目录。 */
export async function testDatabase(): Promise<SqliteDatabaseHandle & { path: string }> {
  const root = await createTemporaryDataRoot();
  onTestFinished(() => root.cleanup());
  const database = openSqliteDatabase({ dataRoot: root.path });
  onTestFinished(() => database.close());
  return { ...database, path: root.path };
}

/** 通过真实仓储保存有效画像，复用生产环境对各列和项目的序列化。 */
export function seedProfile(
  client: SqliteDatabaseHandle['client'],
  effective = makeCandidateProfile(),
  resumeDocumentId: string | null = null,
): SqliteCandidateProfileRepository {
  const repository = new SqliteCandidateProfileRepository(
    client,
    new SqliteProfileDerivedDataManager(client),
  );
  const profileId = parseId('018f0000-0000-7000-8000-000000000601', 'CandidateProfile');
  const createdAt = utcInstant(1);
  repository.createProfile({
    id: profileId,
    name: 'Agent 求职画像',
    createdAt,
    updatedAt: createdAt,
  });
  repository.appendVersion({
    expectedCurrentVersionId: null,
    version: {
      id: parseId('018f0000-0000-7000-8000-000000000602', 'ProfileVersion'),
      profileId,
      versionNo: 1,
      effective,
      resumeDocumentId,
      agentRunId: null,
      isCurrent: true,
      isCandidate: false,
      baseVersionId: null,
      contentHash: parseContentHash('0'.repeat(64)),
      createdAt,
    },
  });
  return repository;
}
