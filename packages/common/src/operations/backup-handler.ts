import path from 'node:path';
import { z } from 'zod';
import type { TaskHandler } from '../tasks/contracts/model.js';
import type { BackupService } from './backup-service.js';

/** 同名数据目录的备份是其兄弟目录，避免捕获备份自身或混用其他实例。 */
export function localBackupDirectory(dataRoot: string): string {
  return path.resolve(dataRoot) + '-backups';
}

const command = z.object({ action: z.enum(['create', 'verify']) }).strict();
const result = z.object({ createdAt: z.string(), directory: z.string().optional() }).strict();

/** 备份路径及待校验快照由服务端确定，任务结果不包含文件清单。 */
export function createBackupTaskHandler(storage?: {
  service: BackupService;
  directory: string;
}): TaskHandler<z.infer<typeof command>, z.infer<typeof result>> {
  return {
    taskType: 'maintenance.backup',
    queueKey: 'file.io',
    payloadSchema: command,
    outputSchema: result,
    defaultMaxAttempts: 1,
    leaseDurationMs: 180_000,
    concurrencyKey: () => 'maintenance:backup',
    lateCancellationPolicy: 'complete',
    async execute(context, payload) {
      context.signal.throwIfAborted();
      if (!storage || !context.taskId) throw new Error('备份需要任务执行器。');
      if (payload.action === 'verify') {
        const latest = (await storage.service.list(storage.directory))[0];
        if (!latest) throw new Error('暂无可校验的备份。');
        const manifest = await storage.service.verify(latest.directory);
        return { createdAt: manifest.createdAt, directory: latest.directory };
      }
      // 任务在发布快照后中断时，手动重试校验同一快照，不重复复制或覆盖。
      const destination = path.join(storage.directory, context.taskId);
      const existing = (await storage.service.list(storage.directory)).some(
        (item) => item.directory === destination,
      );
      const manifest = existing
        ? await storage.service.verify(destination)
        : await storage.service.create(destination);
      return { createdAt: manifest.createdAt, directory: destination };
    },
  };
}
