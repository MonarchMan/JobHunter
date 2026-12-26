import {
  CleanupService,
  type CleanupDataParticipant,
  type AgentReferenceReader,
} from '../../operations/cleanup-service.js';
import { createCleanupTaskHandler } from '../../operations/cleanup-handler.js';
import { createBackupTaskHandler, localBackupDirectory } from '../../operations/backup-handler.js';
import { BackupService } from '../../operations/backup-service.js';
import { SqliteBackupOperations } from '../../persistence/backup-operations.js';
import { SqliteCleanupRepository, DataRootCleanupFileStore } from '../../persistence/cleanup.js';
import type { TaskRuntimeContext, TaskCapability } from '../host/runtime.js';

/** 预览和实际清理必须使用同一组候选数据与引用保护。 */
export interface CleanupInputs {
  readonly participants: readonly CleanupDataParticipant[];
  readonly references: readonly AgentReferenceReader[];
}

/** 按调用方的数据目录与连接装配清理用例，无需启动任务宿主。 */
export function createCleanupService(
  client: TaskRuntimeContext['database']['client'],
  dataRoot: string,
  input: CleanupInputs,
): CleanupService {
  return new CleanupService({
    repository: new SqliteCleanupRepository(client, input.participants, input.references),
    files: new DataRootCleanupFileStore(dataRoot),
  });
}

/** 通用清理机制由各所有者注入候选和引用保护，不读取业务事实表。 */
export function createCleanupTasks(
  context: TaskRuntimeContext,
  input: CleanupInputs,
): TaskCapability {
  // 1、同连接装配参与者，清理任务仍由公共引擎执行。
  context.registry.register(
    createBackupTaskHandler({
      directory: localBackupDirectory(context.dataRoot),
      service: new BackupService(new SqliteBackupOperations(context.dataRoot)),
    }),
  );
  context.registry.register(
    createCleanupTaskHandler({
      cleanup: createCleanupService(context.database.client, context.dataRoot, input),
    }),
  );
  return { close: () => Promise.resolve() };
}
