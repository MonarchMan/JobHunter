import { z } from 'zod';
import type { PlatformProviderKey } from '@jobhunter/recruitment/platform-contracts';
import { platformCommandPayloadSchema, platformCommandSchema } from '../contracts/commands.js';
import { platformResultSchema, type PlatformResult } from './platforms.js';
import { checkpointMatches } from './platform-checkpoint.js';
import type { TaskService } from '@jobhunter/common/tasks';
import type { TaskStatus, EnqueueTaskResult } from '@jobhunter/common/tasks';
import {
  platformFailure,
  platformFailureMessage,
  type PlatformProgress,
} from '@jobhunter/recruitment/platform-application/platform-progress';
import type { PlatformProfileSearchPlanProvider } from '../../contracts/profile-search.js';

/** 页面状态仅含非敏感连接信息、资料词集及受验证的批次结果。 */
export interface WebPlatformSnapshot {
  extensionDisabled?: boolean;
  connection: { generation: number; status: string } | null;
  batch: PlatformResult | null;
  targets?: PlatformResult['targets'];
  saved: Record<string, string>;
  /** 仅投影默认资料的搜索词及修正提示，不传递简历正文。 */
  profileSearch?: { keywords: readonly string[]; error: string | null };
  /** 重启后可独立展示的手动恢复入口，页面无需知道查询摘要和词级游标。 */
  resume?: {
    taskId: string;
    batchNumber: number;
    batchLimit: number;
    restriction: 'access_blocked' | 'rate_limited' | null;
  };
  task: {
    id: string;
    status: TaskStatus;
    error: string | null;
    progress?: PlatformProgress | null;
  } | null;
}

/** 页面只读取非敏感状态；不触碰 Worker 持有的认证上下文。 */
export interface PlatformConnectionReader {
  snapshot(): { generation: number; status: string } | null;
}

/** 幂等令牌避免提交响应丢失后重复发起上游动作。 */
export const webPlatformMutationSchema = z
  .object({
    command: platformCommandPayloadSchema,
    idempotencyToken: z.uuid(),
  })
  .strict();

/** 平台页面的任务发布与安全结果投影。 */
export class WebPlatformService {
  private readonly mutationSchema;

  public constructor(
    private readonly repository: PlatformConnectionReader,
    private readonly tasks: TaskService,
    private readonly providerKey: PlatformProviderKey = 'boss',
    private readonly profiles?: PlatformProfileSearchPlanProvider,
    private readonly enabled: () => boolean = () => true,
    private readonly batchLimit?: number,
  ) {
    this.mutationSchema = webPlatformMutationSchema.extend({
      command: platformCommandSchema(providerKey),
    });
  }

  /** 从有限历史恢复最近一批；刷新页面不会执行网络采集。 */
  public snapshot(): WebPlatformSnapshot {
    // 1、仅投影当前代次结果，不返回原始 payload、调试路径或任务内部字段。
    const connection = this.repository.snapshot();
    const recent = this.tasks.list({ taskType: `platform.${this.providerKey}`, limit: 100 });
    let batch: PlatformResult | null = null;
    const saved = new Map<string, string>();
    for (const task of recent) {
      if (task.status !== 'succeeded') continue;
      const result = platformResultSchema.safeParse(task.result);
      const command = platformCommandPayloadSchema.safeParse(task.payload);
      if (!result.success || result.data.generation !== connection?.generation) continue;
      if (batch === null && result.data.candidates) batch = result.data;
      if (
        command.success &&
        command.data.action === 'detail' &&
        result.data.jobId &&
        !saved.has(command.data.externalJobId)
      )
        saved.set(command.data.externalJobId, result.data.jobId);
    }
    // 2、活动任务单独查询，不能因历史窗口截断而被隐藏。
    const active = this.tasks.list({
      taskType: `platform.${this.providerKey}`,
      statuses: ['pending', 'running'],
      limit: 1,
    })[0];
    const latest = active ?? recent[0];
    const current = platformResultSchema.safeParse(latest?.result);
    const progress =
      current.success && current.data.generation === connection?.generation
        ? (current.data.progress ?? null)
        : null;
    // 3、只投影可搜索的意向词或固定修正说明，绝不传递原始简历正文。
    let profileSearch: WebPlatformSnapshot['profileSearch'];
    let resume: WebPlatformSnapshot['resume'];
    // 3.a、恢复依赖任务和查询的身份，不依赖上个 Worker 已失效的连接代次。
    const checkpoint = current.success ? current.data.progress?.checkpoint : undefined;
    if (progress) delete progress.checkpoint;
    if (this.profiles) {
      try {
        const plan = this.profiles.plan();
        profileSearch = {
          keywords: plan.keywords,
          error: null,
        };
        if (
          checkpoint &&
          latest &&
          (latest.status === 'failed' || latest.status === 'cancelled') &&
          !latest.parentTaskId &&
          !latest.idempotencyKey.startsWith('schedule:') &&
          this.enabled() &&
          checkpointMatches(
            checkpoint,
            plan,
            this.batchLimit ?? checkpoint.batchLimit,
            Date.now(),
            this.providerKey,
          )
        ) {
          const source = platformCommandSchema(this.providerKey).safeParse(latest.payload);
          const failure = current.success ? current.data.progress?.failure : null;
          if (source.success && source.data.action === 'acquire' && source.data.profileSearch)
            resume = {
              taskId: String(latest.id),
              batchNumber: checkpoint.completedBatches + 1,
              batchLimit: checkpoint.batchLimit,
              restriction:
                failure?.category === 'access_blocked' || failure?.category === 'rate_limited'
                  ? failure.category
                  : null,
            };
        }
      } catch (error) {
        profileSearch = {
          keywords: [],
          error: platformFailureMessage(platformFailure(error, false)),
        };
      }
    }
    return {
      ...(!this.enabled() ? { extensionDisabled: true } : {}),
      connection,
      ...(profileSearch ? { profileSearch } : {}),
      ...(resume ? { resume } : {}),
      ...(current.success &&
      current.data.generation === connection?.generation &&
      current.data.status === 'selection_required'
        ? { targets: current.data.targets }
        : {}),
      batch,
      saved: Object.fromEntries(saved),
      task: latest
        ? {
            id: String(latest.id),
            status: latest.status,
            progress,
            error:
              latest.status === 'failed' || latest.status === 'cancelled'
                ? progress?.failure
                  ? platformFailureMessage(progress.failure)
                  : latest.status === 'cancelled'
                    ? '任务已取消，已入库职位保留。'
                    : '操作失败，已停止请求。历史任务没有结构化诊断，请查看任务记录。'
                : null,
          }
        : null,
    };
  }

  /** 停用时只释放当时代次，旧命令无法关闭后来重新建立的连接。 */
  public release(epoch: number): void {
    const connection = this.repository.snapshot();
    if (!connection || connection.status === 'disconnected') return;
    this.tasks.enqueue({
      taskType: `platform.${this.providerKey}`,
      payload: { action: 'disconnect', generation: connection.generation },
      idempotencyKey: `extension:release:${this.providerKey}:${String(epoch)}`,
    });
  }

  /** Web 只入队，调试连接和上游调用均留在 Worker。 */
  public mutate(input: unknown): { kind: EnqueueTaskResult['kind']; taskId: string } {
    // 1、边界严格校验，重试同一令牌时由队列返回原任务。
    const mutation = this.mutationSchema.parse(input);
    if (mutation.command.action !== 'disconnect' && !this.enabled())
      throw new TypeError('该平台扩展已禁用。');
    const result = this.tasks.enqueue({
      taskType: `platform.${this.providerKey}`,
      payload: mutation.command,
      idempotencyKey: `platform:${this.providerKey}:${mutation.idempotencyToken}`,
    });
    return { kind: result.kind, taskId: result.task.id };
  }
}

/** 保留 BOSS 页面调用兼容，其他平台需要显式独立装配。 */
export {
  WebPlatformService as WebBossService,
  webPlatformMutationSchema as webBossMutationSchema,
  type WebPlatformSnapshot as WebBossSnapshot,
};
