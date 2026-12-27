import { onTestFinished } from 'vitest';
import { createTemporaryDataRoot } from '../../src/testing/index.js';
import { openSqliteDatabase, type SqliteDatabaseHandle } from '../../src/persistence/connection.js';

/** 每条用例独享一个数据根目录，先释放连接再删除临时文件。 */
export async function database(runMigrations = true): Promise<SqliteDatabaseHandle> {
  const root = await createTemporaryDataRoot('jh-integration-');
  onTestFinished(() => root.cleanup());
  const db = openSqliteDatabase({ dataRoot: root.path, runMigrations });
  onTestFinished(() => {
    db.close();
  });
  return db;
}
