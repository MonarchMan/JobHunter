import { createHash } from 'node:crypto';
import { SecretString, type AppConfig } from '../../config/index.js';
import { canonicalTaskDataRoot } from '../../persistence/task-service-lock.js';

// 只读页面通过客户端通知宿主，不能把调度器和工作线程装进页面。
export { observeCommittedChanges } from '../../persistence/revision-observer.js';
export { requestTaskService, HostBridgeConnectionError } from './host-bridge-client.js';

/** 配置来源标签不影响等价性；密钥参与摘要但绝不通过 IPC 或日志传输明文。 */
export function taskHostConfiguration(config: AppConfig): string {
  function values(value: unknown): unknown {
    if (value instanceof SecretString) return value.reveal();
    if (Array.isArray(value)) return value.map(values);
    if (value && typeof value === 'object') {
      if ('value' in value && 'source' in value) return values(value.value);
      return Object.fromEntries(
        Object.entries(value)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, entry]) => [key, values(entry)]),
      );
    }
    return value;
  }
  return createHash('sha256')
    .update(
      JSON.stringify({
        runtime: 6,
        config: values({
          ...config,
          bootstrap: {
            ...config.bootstrap,
            dataRoot: {
              ...config.bootstrap.dataRoot,
              value: canonicalTaskDataRoot(config.bootstrap.dataRoot.value),
            },
          },
        }),
      }),
    )
    .digest('hex');
}
