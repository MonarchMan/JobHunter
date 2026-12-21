import { z } from 'zod';
import {
  classifyTaskError,
  isTaskErrorRetryable,
  TaskExecutionError,
  type TaskHandler,
} from '@jobhunter/common/tasks';
import {
  manualJobScoreTaskPayloadSchema,
  type createManualJobScoreTaskHandler,
} from './manual-job-score-handler.js';

const itemSchema = z
  .object({
    jobRevisionId: z.uuidv7(),
    status: z.enum(['succeeded', 'failed']),
    result: z.unknown(),
    error: z.string().nullable(),
  })
  .strict();
const progressSchema = z.object({ items: z.array(itemSchema).max(100) }).strict();
const payloadSchema = z
  .object({
    jobRevisionIds: z
      .array(z.uuidv7())
      .min(1)
      .max(100)
      .refine((ids) => new Set(ids).size === ids.length),
    jobIds: z.array(z.uuidv7()).min(1).max(100).optional(),
    profileVersionId: z.uuidv7(),
    mode: z.enum(['rules', 'llm']),
    progress: progressSchema.optional(),
  })
  .strict();

/** 一个任务串行执行整批职位；逐项持久化，已成功项在所有重试中跳过。 */
export function createBatchJobScoreTaskHandler(
  single: ReturnType<typeof createManualJobScoreTaskHandler>,
): TaskHandler<z.infer<typeof payloadSchema>, z.infer<typeof progressSchema>> {
  return {
    taskType: 'match.score-batch',
    queueKey: 'match.scoring',
    payloadSchema,
    outputSchema: progressSchema,
    defaultMaxAttempts: 3,
    leaseDurationMs: single.leaseDurationMs,
    retryPayload: (value, result) => {
      const payload = payloadSchema.parse(value);
      const progress = progressSchema.safeParse(result);
      if (!progress.success) return payload;
      // 公开检查点不重发旧失败，但恢复输入仍保留尚未处理项目的阶段结果。
      const items = new Map(
        [...(payload.progress?.items ?? []), ...progress.data.items].map((item) => [
          item.jobRevisionId,
          item,
        ]),
      );
      return { ...payload, progress: { items: [...items.values()] } };
    },
    async execute(context, payload) {
      const recovered = new Map(
        (payload.progress?.items ?? [])
          .filter((item) => payload.jobRevisionIds.includes(item.jobRevisionId))
          .map((item) => [item.jobRevisionId, item]),
      );
      // 已提交的成功项可以恢复，旧失败仅提供私有续跑输入。
      const items = new Map([...recovered].filter(([, item]) => item.status === 'succeeded'));
      const failures: TaskExecutionError[] = [];
      // 1、使用冻结修订逐项执行，不再创建子任务；检查点只包含结果 ID 和脱敏错误。
      for (const jobRevisionId of payload.jobRevisionIds) {
        if (context.signal.aborted)
          throw new TaskExecutionError('cancelled', '批量评分已取消。', {
            result: { items: [...items.values()] },
          });
        const previous = recovered.get(jobRevisionId);
        if (previous?.status === 'succeeded') continue;
        const base = {
          jobRevisionId,
          profileVersionId: payload.profileVersionId,
          mode: payload.mode,
          requireModelScore: true,
        };
        const input = manualJobScoreTaskPayloadSchema.parse(
          single.retryPayload?.(base, previous?.result) ?? base,
        );
        let item: z.infer<typeof itemSchema>;
        try {
          // 子处理器不能覆盖批次检查点；本轮 attempt 仍由批次统一控制。
          const { checkpoint: _checkpoint, ...childContext } = context;
          void _checkpoint;
          const result = await single.execute(childContext, input);
          item = { jobRevisionId, status: 'succeeded', result, error: null };
        } catch (error) {
          const classified = classifyTaskError(error);
          failures.push(classified);
          item = {
            jobRevisionId,
            status: 'failed',
            result: classified.result ?? null,
            error: classified.safeSummary,
          };
        }
        items.set(jobRevisionId, item);
        context.checkpoint?.({ items: [...items.values()] });
      }
      // 2、失败不能伪装为整体成功；重试输入保留成功项，失败项重新运行统一职位分析。
      const result = { items: [...items.values()] };
      const failed = result.items.filter((item) => item.status === 'failed');
      // 2.a、不可重试子项优先决定批次分类，禁止把确定性校验失败包装成网络故障。
      const failure = failures.find((candidate) => !isTaskErrorRetryable(candidate)) ?? failures[0];
      if (failed.length && failure)
        throw new TaskExecutionError(
          failure.category,
          `${String(failed.length)} 个职位评分失败，共 ${String(payload.jobRevisionIds.length)} 个；重试仅处理失败项。`,
          {
            retryable: isTaskErrorRetryable(failure),
            cause: failure,
            result,
            ...(failure.retryAfterAt === null ? {} : { retryAfterAt: failure.retryAfterAt }),
          },
        );
      return result;
    },
  };
}
