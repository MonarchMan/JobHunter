import { parseId, type JobSourceId } from '@jobhunter/common/domain';
import { ZodError, type z } from 'zod';
import type { ExtensionService } from '../extensions/catalog.js';
import type { PlatformProviderKey } from '../platform/contracts/catalog.js';
import type { PlatformCommand } from '../platform/contracts/commands.js';
import type { sourceSyncTaskPayloadSchema } from './job-sync-handler.js';
import type { SyncRepository } from './model.js';

/** 三个宿主共用同一准入规则。每次重试在队列事务内读取最新状态，不持有启停快照。 */
export function collectionRetryGuards(
  sources: Pick<SyncRepository, 'getSource'>,
  extensions: Pick<ExtensionService, 'enabledPlatforms'>,
): {
  readonly sync: (payload: z.infer<typeof sourceSyncTaskPayloadSchema>) => string | null;
  readonly detail: (payload: { sourceId: string }) => string | null;
  readonly health: (payload: { sourceId: string }) => string | null;
  readonly platform: (key: PlatformProviderKey) => (command: PlatformCommand) => string | null;
} {
  /** 1、探活允许诊断未启用的渠道，扩展开关对所有采集操作生效。 */
  function sourceReason(sourceId: string, healthOnly = false): string | null {
    let id: JobSourceId;
    try {
      id = parseId(sourceId, 'JobSource');
    } catch {
      return '来源标识无效。';
    }
    let source: ReturnType<SyncRepository['getSource']>;
    try {
      source = sources.getSource(id);
    } catch (error) {
      // 单条来源的 JSON 或策略结构损坏只阻止该任务。数据库故障仍向上抛出并回滚。
      if (error instanceof ZodError || error instanceof SyntaxError) return '来源配置无效。';
      throw error;
    }
    if (!source) return '来源不存在。';
    if (source.extensionDisabled) return '所属扩展已禁用。';
    if (!healthOnly && !source.enabled) return '来源或所属渠道已停用。';
    return null;
  }
  return {
    /** 2、检查整个剩余批次，发现已完成时允许独立恢复评分。 */
    sync(payload) {
      const done = new Set(payload.resume?.runs.map((run) => run.sourceId));
      for (const id of 'sourceId' in payload ? [payload.sourceId] : payload.sourceIds) {
        if (done.has(id)) continue;
        const reason = sourceReason(id);
        if (reason) return reason;
      }
      return null;
    },
    detail: ({ sourceId }) => sourceReason(sourceId),
    health: ({ sourceId }) => sourceReason(sourceId, true),
    /** 3、平台停用后仍可重试释放旧连接。 */
    platform: (key) => (command) =>
      command.action === 'disconnect' || extensions.enabledPlatforms().includes(key)
        ? null
        : '该平台扩展已禁用。',
  };
}
