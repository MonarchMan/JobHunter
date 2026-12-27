import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { createLocalCliContainer } from '../../src/container.js';
import { join } from 'node:path';
import { expect, onTestFinished } from 'vitest';
import {
  openSqliteDatabase,
  type SqliteDatabaseHandle,
} from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { parseContentHash, parseId, utcInstant } from '@jobhunter/common/domain';
import { SqliteProfileDerivedDataManager } from '@jobhunter/matching/persistence/profile-derived-data-manager';
import { SqliteCandidateProfileRepository } from '@jobhunter/user/persistence';
import { makeCandidateProfile } from '@jobhunter/user/testing';
import { command } from './cli.js';

/** 只在隔离目录初始化命令环境，保留含空格和中文的路径。 */
export async function commandDatabase(
  options: { initialize?: boolean } = {},
): Promise<SqliteDatabaseHandle> {
  const root = await createTemporaryDataRoot();
  onTestFinished(() => root.cleanup());
  const dataRoot = join(root.path, '中文 数据');
  if (options.initialize !== false) expect((await command(dataRoot, ['init'])).exitCode).toBe(0);
  const database = openSqliteDatabase({ dataRoot });
  onTestFinished(() => database.close());
  return database;
}

/** 在未执行 init 的数据库上装配 CLI，支持查询模式和自动启动任务。 */
export async function cliFixture(): Promise<{
  database: SqliteDatabaseHandle;
  config: ReturnType<typeof resolveAppConfig>;
  container: ReturnType<typeof createLocalCliContainer>;
}> {
  const database = await commandDatabase({ initialize: false });
  const { dataRoot } = database;
  const bootstrap = resolveBootstrapConfig({ cli: { dataRoot }, environment: {}, cwd: dataRoot });
  const config = resolveAppConfig({ bootstrap, environment: {} });
  const container = createLocalCliContainer(config, { workspaceRoot: dataRoot });
  onTestFinished(() => container.close());
  return { database, config, container };
}

/** 复用已有导入记录，或为同步、评分命令创建已确认目标岗位的用户。 */
export function seedProfile(
  client: SqliteDatabaseHandle['client'],
  source?: { profileId: string; resumeDocumentId: string },
): string {
  const repository = new SqliteCandidateProfileRepository(
    client,
    new SqliteProfileDerivedDataManager(client),
  );
  const profileId = parseId(
    source?.profileId ?? '018f0000-0000-7000-8000-000000000605',
    'CandidateProfile',
  );
  const createdAt = utcInstant(10);
  if (!source)
    repository.createProfile({ id: profileId, name: '测试画像', createdAt, updatedAt: createdAt });
  const profile = makeCandidateProfile({
    targetRoles: ['Agent 开发'],
    skills: [
      {
        name: 'TypeScript',
        level: 'proficient',
        evidence: [{ source: 'resume', quote: 'TypeScript Agent 项目' }],
      },
    ],
    yearsOfExperience: 3,
  });
  repository.appendVersion({
    expectedCurrentVersionId: null,
    version: {
      id: parseId('018f0000-0000-7000-8000-000000000606', 'ProfileVersion'),
      profileId,
      versionNo: 1,
      createdAt,
      effective: {
        ...profile,
        preferences: { ...profile.preferences, locations: source ? ['深圳'] : ['北京'] },
      },
      resumeDocumentId: source?.resumeDocumentId ?? null,
      agentRunId: null,
      baseVersionId: null,
      isCurrent: true,
      isCandidate: false,
      contentHash: parseContentHash('c'.repeat(64)),
    },
  });
  return profileId;
}
