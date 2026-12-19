import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadRuntimeAppConfig } from '@jobhunter/common/config/index';
import { platformProviderKeys } from '@jobhunter/recruitment/contracts/platform';
import { createSafeLogger, pruneWebLogs, type SafeLogger } from '@jobhunter/common/logging';

/** Next 开发热重载也复用同一写入者；不同进程使用不同文件，避免轮转竞争。 */
const state = globalThis as typeof globalThis & { __jobhunterWebLogger?: Promise<SafeLogger> };
export function getWebLogger(): Promise<SafeLogger> {
  return (state.__jobhunterWebLogger ??= (async () => {
    const config = await loadRuntimeAppConfig({
      platformProviderKeys,
      workspaceRoot:
        process.env.JOBHUNTER_WORKSPACE_ROOT ?? path.resolve(import.meta.dirname, '../../../..'),
    });
    const hostRunId = randomUUID();
    const directory = path.join(config.bootstrap.dataRoot.value, 'logs');
    const logger = createSafeLogger({
      onDegraded: () => {
        delete state.__jobhunterWebLogger;
      },
      context: { component: 'web', hostRunId },
      level: config.logLevel.value,
      consoleLevel: config.consoleLogLevel?.value ?? 'warn',
      format: config.logFormat?.value ?? 'auto',
      logFile: path.join(directory, `web-${String(process.pid)}-${hostRunId}.log`),
    });
    // 回收历史文件不阻塞触发初始化的 HTTP 异常响应。
    void pruneWebLogs(directory).catch((error: unknown) => {
      logger.warn('web.log_cleanup_failed', { error });
    });
    return logger;
  })().catch((error: unknown) => {
    // 配置或目录暂不可用时允许下一次请求重新初始化。
    delete state.__jobhunterWebLogger;
    const fallback = createSafeLogger({ level: 'warn', format: 'auto' });
    fallback.error('web.logging_init_failed', { error });
    return fallback;
  }));
}
