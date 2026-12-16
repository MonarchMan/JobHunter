import { currentTaskExecution } from '@jobhunter/common/tasks';
import type { RepositorySet, UnitOfWork } from '../ports/unit-of-work.js';
import type Database from 'better-sqlite3';
import { SqliteJobRepository } from './job-repository.js';
import { SqliteSyncRepository } from './sync-repository.js';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';

/** 将多个 SQLite 仓储绑定到同一个同步事务边界。 */
export class SqliteUnitOfWork implements UnitOfWork {
  readonly #transaction: <TResult>(work: () => TResult) => TResult;
  readonly #repositories: RepositorySet;
  readonly #client: Database.Database;

  public constructor(client: Database.Database, blockedSources?: () => ReadonlySet<string>) {
    this.#client = client;
    this.#repositories = {
      jobs: new SqliteJobRepository(client),
      sync: new SqliteSyncRepository(client, blockedSources),
      tasks: new SqliteTaskRepository(client),
    };
    // 1、读取前预留写入权，避免调度连接提交后，旧 WAL 读快照升级写入时报 SQLITE_BUSY_SNAPSHOT。
    const transaction = client.transaction((work: () => unknown) => work());
    this.#transaction = ((work) => transaction.immediate(work)) as <TResult>(
      work: () => TResult,
    ) => TResult;
  }

  /** 在事务中执行仓储操作，禁止异步回调跨出事务生命周期。 */
  public run<TResult>(work: (repositories: RepositorySet) => TResult): TResult {
    // 1、开启 SQLite 事务；2、执行同步用例；3、拒绝 Promise；4、提交或回滚。
    return this.#transaction(() => {
      // 同步写事务与租约回收互斥，旧执行线程不能再写观察、正文或派发详情。
      const execution = currentTaskExecution();
      if (
        execution &&
        (execution.taskType === 'source.sync' || execution.taskType === 'source.job-detail') &&
        !this.#client
          .prepare(
            `SELECT 1 FROM tasks WHERE id=? AND status='running' AND lease_owner=? AND attempt_count=? AND lease_expires_at>?`,
          )
          .get(execution.taskId, execution.owner, execution.attempt, execution.now())
      )
        throw new Error('Source task lost its execution lease.');
      const result = work(this.#repositories);
      if (result instanceof Promise) {
        throw new TypeError(
          'UnitOfWork callbacks must be synchronous and cannot return a Promise.',
        );
      }
      return result;
    });
  }
}
