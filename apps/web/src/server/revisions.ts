import type { AppConfig } from '@jobhunter/common/config/index';
import type { RevisionScope, RevisionSnapshot } from '@jobhunter/common/data-revisions';
import { RevisionRegistry } from '@jobhunter/common/data-revisions';
import {
  requestTaskService,
  taskHostConfiguration,
  observeCommittedChanges,
} from '@jobhunter/common/task-host-runtime';
import type { WebDataRuntime } from './web-data-runtime.js';

/** 页面与命令桥之间只交换固定大小的快照。没有外层宿主的测试容器使用连接内的注册表。 */
export function connectRevisions({
  database,
  config,
}: Pick<WebDataRuntime, 'database' | 'config'>) {
  const local = process.env.TASK_HOST_TOKEN ? null : new RevisionRegistry();
  const bridge = local ? null : hostOptions(config);
  let generation = 0;
  observeCommittedChanges(database.client, (scopes: RevisionScope[]) => {
    if (!bridge) return local?.invalidate(scopes);
    // 通知失败不重做业务操作，下一次检查强制重新校验。
    void requestTaskService({ ...bridge, method: 'invalidate', value: scopes }).catch(() => {
      generation++;
    });
  });
  return async (cursor: string | undefined, signal: AbortSignal): Promise<RevisionSnapshot> => {
    if (!bridge && local) return local.wait(cursor, signal);
    if (!bridge) throw new Error('Missing revision bridge');
    const value = (await requestTaskService({
      ...bridge,
      method: 'revisions',
      value: cursor?.split('|').at(-1),
      signal,
      timeoutMs: 26_000,
    })) as RevisionSnapshot;
    return generation
      ? { ...value, instanceId: String(generation) + '|' + value.instanceId }
      : value;
  };
}

function hostOptions(config: AppConfig): { dataRoot: string; configuration: string } {
  return {
    dataRoot: config.bootstrap.dataRoot.value,
    configuration: taskHostConfiguration(config),
  };
}
