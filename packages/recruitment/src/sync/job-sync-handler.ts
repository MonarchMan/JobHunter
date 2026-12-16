import { parseId, utcInstant } from '@jobhunter/common/domain';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { z } from 'zod';
import { taskErrorCategorySchema } from '@jobhunter/common/task-contracts';
import {
  TaskExecutionError,
  isTaskErrorRetryable,
  type TaskErrorCategory,
  type TaskHandler,
} from '@jobhunter/common/tasks';
import type { SyncScoringStage } from '../contracts/sync-scoring.js';
import type { JobSyncService } from './job-sync-service.js';
import { sourceTaskErrors } from './source-task-error.js';

/** 单个来源的发现阶段输出。 */
const sourceSyncRunOutputSchema = z
  .object({
    sourceId: z.string().trim().min(1),
    runId: z.string().trim().min(1),
    status: z.enum(['succeeded', 'partial', 'failed', 'cancelled', 'conflict']),
    coverage: z.enum(['complete', 'partial', 'unknown']).nullable(),
  })
  .strict();

/** 评分阶段单项结果，与 SyncScoringItemRecord 同构。 */
const scoringItemSchema = z
  .object({
    jobId: z.string().trim().min(1),
    status: z.enum(['succeeded', 'failed']),
    result: z.unknown(),
    error: z.string().nullable(),
    errorCategory: taskErrorCategorySchema.optional(),
    retryable: z.boolean().optional(),
  })
  .strict();

/** 评分阶段进度，与 SyncScoringProgress 同构。 */
const scoringProgressSchema = z
  .object({
    items: z.array(scoringItemSchema),
    degraded: z.number().int().nonnegative(),
  })
  .strict();

/** 恢复快照：已完成的发现运行、跨尝试累计的可评分职位和评分进度；仅由 retryPayload 写入。 */
const syncResumeSchema = z
  .object({
    scans: z.record(z.string(), z.unknown()).optional(),
    // 第一条来源尚未完成时，已提交的职位也需要恢复。
    runs: z.array(sourceSyncRunOutputSchema).max(10),
    accJobIds: z.array(z.string().trim().min(1)),
    scoring: scoringProgressSchema.optional(),
  })
  .strict();

const triggerSchema = z.enum(['manual', 'schedule', 'retry']);

/** 来源同步任务输入；resume 字段只出现在重试恢复路径，入口不得提供。 */
export const sourceSyncTaskPayloadSchema = z.union([
  z
    .object({
      sourceId: z.string().trim().min(1),
      trigger: triggerSchema,
      resume: syncResumeSchema.optional(),
    })
    .strict(),
  z
    .object({
      sourceIds: z.array(z.string().trim().min(1)).min(2).max(10),
      trigger: triggerSchema,
      resume: syncResumeSchema.optional(),
    })
    .refine((payload) => new Set(payload.sourceIds).size === payload.sourceIds.length)
    .strict(),
]);

/** 输出中评分阶段的可选扩展字段。 */
const scoringOutputFields = {
  scoring: scoringProgressSchema.optional(),
  /** 评分阶段整体跳过的原因；执行过评分（含部分失败）时缺省。 */
  skippedReason: z.enum(['disabled', 'no_profile']).optional(),
} as const;

/** 来源同步任务输出：发现运行结果加可选的评分阶段进度；旧行没有评分字段，天然兼容。 */
export const sourceSyncTaskOutputSchema = z.union([
  z
    .object({
      runId: z.string().trim().min(1),
      status: z.enum(['succeeded', 'partial', 'failed', 'cancelled', 'conflict']),
      coverage: z.enum(['complete', 'partial', 'unknown']).nullable(),
      ...scoringOutputFields,
    })
    .strict(),
  z
    .object({
      runs: z.array(sourceSyncRunOutputSchema).min(2).max(10),
      ...scoringOutputFields,
    })
    .strict(),
]);

/** 任务检查点形状：比最终输出多携带 accJobIds，供恢复时确定评分范围。 */
// 来源摘要由仓储在同一提交中维护，恢复仅信任任务已确认的完成集合。
const checkpointResultSchema = syncResumeSchema;

/** 扫描的来源取消归入调度的取消状态，其余错误共用来源分类。 */
function taskErrorCategory(sourceCategory: string | null): TaskErrorCategory {
  return sourceCategory === 'cancelled'
    ? 'cancelled'
    : (sourceTaskErrors.get(sourceCategory) ?? 'permanent');
}

/** 应用层使用的类型约束。 */
type RunOutput = z.infer<typeof sourceSyncRunOutputSchema>;

/** 应用层使用的类型约束。 */
type ScoringProgress = z.infer<typeof scoringProgressSchema>;

/**
 * 执行单来源发现阶段并把失败分类为任务错误。
 * 成功返回运行输出与本运行新增/修订职位；失败抛出后由调用方决定单来源直抛或多来源收集。
 */
async function runDiscoveryStage(
  service: Pick<JobSyncService, 'run'>,
  input: { readonly sourceId: string; readonly trigger: 'manual' | 'schedule' | 'retry' },
  signal: AbortSignal,
  remember: (ids: readonly string[]) => void,
): Promise<RunOutput> {
  let result: Awaited<ReturnType<JobSyncService['run']>>;
  try {
    result = await service.run(
      {
        sourceId: parseId(input.sourceId, 'JobSource'),
        trigger: input.trigger,
        onCommittedJob: (id) => {
          remember([id]);
        },
      },
      signal,
    );
  } catch (error) {
    if (error instanceof SourceError) {
      throw new TaskExecutionError(taskErrorCategory(error.category), error.safeDiagnostic, {
        cause: error,
        ...(error.retryAfterAt === null ? {} : { retryAfterAt: utcInstant(error.retryAfterAt) }),
      });
    }
    throw error;
  }
  if (result.kind === 'conflict') {
    // 手动与差异周期计划可能部分重叠，冲突来源不得当作本轮已完成。
    throw new TaskExecutionError('io_temporary', '该来源正在同步，请稍后重试。');
  }
  // 分类或抛错前合并本轮已提交的变更，重试时这些职位通常已是 unchanged。
  remember(result.scorableJobIds);
  if (
    result.status === 'failed' ||
    (result.status === 'partial' &&
      (result.errorCategory === 'temporary' ||
        result.errorCategory === 'rate_limited' ||
        result.failureCause !== undefined))
  ) {
    throw new TaskExecutionError(
      taskErrorCategory(result.errorCategory),
      result.errorSummary ?? 'Source synchronization failed.',
      {
        cause: result.failureCause,
        ...(result.failureCause instanceof SourceError && result.failureCause.retryAfterAt !== null
          ? { retryAfterAt: utcInstant(result.failureCause.retryAfterAt) }
          : {}),
      },
    );
  }
  if (result.status === 'cancelled') {
    throw new TaskExecutionError('cancelled', 'Source synchronization was cancelled.');
  }
  return {
    sourceId: input.sourceId,
    runId: result.runId,
    status: result.status,
    coverage: result.coverage,
  };
}

/** 依据已保存的检查点构造恢复输入；无有效检查点时整任务重跑。 */
function withResumeFromCheckpoint(value: unknown, result: unknown): unknown {
  const parsed = sourceSyncTaskPayloadSchema.safeParse(value);
  if (!parsed.success) return value;
  const checkpoint = checkpointResultSchema.safeParse(result);
  if (!checkpoint.success) return value;
  const { resume, ...base } = parsed.data;
  const { runs, accJobIds, scoring } = checkpoint.data;
  // 1、公开检查点只含本次评分；私有恢复输入保留尚未重跑项的阶段结果。
  const previous = resume?.scoring;
  const progress =
    scoring && previous
      ? {
          ...scoring,
          items: [
            ...new Map(
              [...previous.items, ...scoring.items].map((item) => [item.jobId, item]),
            ).values(),
          ],
        }
      : (scoring ?? previous);
  return { ...base, resume: { runs, accJobIds, ...(progress ? { scoring: progress } : {}) } };
}

/** 创建来源同步任务处理器：阶段 A 抓取发现，阶段 B 在同一任务内执行自动评分（ADR-0061）。 */
export function createSourceSyncTaskHandler(
  // 1、校验来源快照；2、执行发现阶段并按检查点恢复；3、注入的评分阶段逐项评分；4、失败分类为可重试或终态。
  service: Pick<JobSyncService, 'run'>,
  options: { readonly scoringStage?: SyncScoringStage } = {},
): TaskHandler<
  z.infer<typeof sourceSyncTaskPayloadSchema>,
  z.infer<typeof sourceSyncTaskOutputSchema>
> {
  return {
    taskType: 'source.sync',
    payloadSchema: sourceSyncTaskPayloadSchema,
    outputSchema: sourceSyncTaskOutputSchema,
    defaultMaxAttempts: 3,
    leaseDurationMs: 10 * 60_000,
    concurrencyKey: (payload) =>
      `source-sync:${'sourceId' in payload ? payload.sourceId : [...payload.sourceIds].sort().join('|')}`,
    retryPayload: withResumeFromCheckpoint,
    manualRetryPayload: withResumeFromCheckpoint,
    /** 执行应用适配器的该项操作。 */
    async execute(context, payload) {
      const requestedIds = 'sourceId' in payload ? [payload.sourceId] : payload.sourceIds;
      const multi = !('sourceId' in payload);
      const resume = payload.resume ?? null;
      // 1、发现阶段：恢复快照中的来源直接跳过；多来源每完成一个来源落一次检查点。
      const runs: RunOutput[] = [...(resume?.runs ?? [])];
      const discovered = new Set(runs.map((run) => run.sourceId));
      const pending = new Set(resume?.accJobIds);
      // 已完成来源与已写入的职位分别恢复，快照不得随下一个来源继续变化。
      const checkpointDiscovery = (): void => {
        context.checkpoint?.({ runs: [...runs], accJobIds: [...pending] });
      };
      const remember = (ids: readonly string[]): void => {
        const size = pending.size;
        for (const id of ids) pending.add(id);
        if (pending.size !== size && options.scoringStage) checkpointDiscovery();
      };
      const failures: { error: unknown }[] = [];
      for (const sourceId of requestedIds) {
        if (discovered.has(sourceId)) continue;
        context.signal.throwIfAborted();
        try {
          const stage = await runDiscoveryStage(
            service,
            { sourceId, trigger: payload.trigger },
            context.signal,
            remember,
          );
          runs.push(stage);
        } catch (error) {
          if (error instanceof TaskExecutionError && error.category === 'cancelled') throw error;
          if (!multi) throw error;
          failures.push({ error });
        }
        if (multi) checkpointDiscovery();
      }
      // 2、聚合运行全部结束后再失败，使同一任务重试时不会漏掉后续来源。
      const first = failures[0];
      if (first) throw first.error;
      const accJobIds = [...pending];

      // 3、评分阶段：发现完成先落检查点，评分中途崩溃恢复不再重跑发现。
      let scoring: ScoringProgress | null = resume?.scoring ?? null;
      let skippedReason: 'disabled' | 'no_profile' | undefined;
      if (options.scoringStage && accJobIds.length > 0) {
        // 上轮评分仅传入私有续跑，当前公开检查点不回填旧评分错误。
        context.checkpoint?.({ runs, accJobIds });
        // 评分实现不得直接写任务级检查点，只能经回调合并运行结果后落库。
        const { checkpoint: _checkpoint, ...stageContext } = context;
        void _checkpoint;
        try {
          const outcome = await options.scoringStage.run({
            context: stageContext,
            jobIds: accJobIds,
            previous: scoring,
            checkpoint: (progress) => {
              context.checkpoint?.({ runs, accJobIds, scoring: progress });
            },
          });
          if (outcome.kind === 'completed') {
            scoring = {
              items: [...outcome.progress.items],
              degraded: outcome.progress.degraded,
            };
          } else {
            scoring = null;
            skippedReason = outcome.reason;
          }
        } catch (error) {
          // 3.a、评分阶段取消：保留已提交的发现与逐项进度，便于诊断与手动重试续跑。
          if (error instanceof TaskExecutionError && error.category === 'cancelled') {
            const partial = scoringProgressSchema.safeParse(error.result);
            throw new TaskExecutionError('cancelled', error.safeSummary, {
              result: {
                runs,
                accJobIds,
                ...(partial.success ? { scoring: partial.data } : {}),
              },
            });
          }
          throw error;
        }
      }

      // 4、评分失败不掩盖已提交的同步；摘要明示进度，重试只补跑失败项。
      if (scoring) {
        const total = scoring.items.length;
        const failures = scoring.items.filter((item) => item.status === 'failed');
        if (failures.length > 0) {
          // 4.a、优先报告不可重试失败，避免网络错误掩盖配置、校验及内部故障。
          const canRetry = (item: (typeof failures)[number]): boolean =>
            isTaskErrorRetryable({
              category: item.errorCategory ?? 'permanent',
              retryable: item.retryable ?? null,
            });
          const representative = failures.find((item) => !canRetry(item)) ?? failures[0];
          if (!representative) throw new Error('Missing scoring failure.');
          throw new TaskExecutionError(
            representative.errorCategory ?? 'permanent',
            `评分 ${String(total - failures.length)}/${String(total)} 完成。${representative.error ?? '评分失败，未记录具体原因。'}`,
            { retryable: failures.every(canRetry), result: { runs, accJobIds, scoring } },
          );
        }
      }
      const scoringFields = {
        ...(scoring ? { scoring } : {}),
        ...(skippedReason ? { skippedReason } : {}),
      };
      if (!multi) {
        const run = runs[0];
        if (!run) throw new Error('Source sync finished without a run output.');
        return {
          runId: run.runId,
          status: run.status,
          coverage: run.coverage,
          ...scoringFields,
        };
      }
      return { runs, ...scoringFields };
    },
  };
}
