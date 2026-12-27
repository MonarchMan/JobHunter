import { onTestFinished } from 'vitest';
import { utcInstant, type IdGenerator } from '@jobhunter/common/domain';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import {
  openSqliteDatabase,
  type SqliteDatabaseHandle,
} from '@jobhunter/common/persistence/connection';
import { SqliteArtifactStore } from '@jobhunter/user/persistence/artifact-store';

/** 单个用例内按起点划分互不重叠的 UUID 序列，支持并发连接。 */
export function sequentialIds(start: number): IdGenerator {
  let next = start;
  return { generate: () => `018f0000-0000-7000-8000-${(next++).toString(16).padStart(12, '0')}` };
}

/** 文档导入与面经研究共用独立临时库。先关闭连接，再清理关联文件。 */
export async function openUserFixture(start: number): Promise<{
  handle: SqliteDatabaseHandle;
  artifacts: SqliteArtifactStore;
  ids: IdGenerator;
}> {
  const root = await createTemporaryDataRoot('jobhunter-user-documents-');
  onTestFinished(() => root.cleanup());
  const handle = openSqliteDatabase({ dataRoot: root.path });
  onTestFinished(() => {
    handle.close();
  });
  return {
    handle,
    artifacts: new SqliteArtifactStore(handle.client, root.path),
    ids: sequentialIds(start),
  };
}

/** 同一时刻导入的内容依赖内容签名去重。 */
export const fixedClock = { now: () => utcInstant(1_800_000_000_000) };
