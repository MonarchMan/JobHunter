import { parseContentHash, parseId, utcInstant } from '@jobhunter/common/domain';
import { isSourceError } from '@jobhunter/recruitment/source-contracts';
import { z } from 'zod';
import { TaskExecutionError, type TaskHandler } from '@jobhunter/common/tasks';
import type { JobDetailService } from './job-detail-service.js';
import { detailConcurrencyKey } from './model.js';
import { sourceTaskErrors } from './source-task-error.js';

/** 归一化所需的列表原文仅进入私有输入。 */
const itemSchema = z
  .object({
    listContentHash: z.string().trim().min(1),
    adapterVersion: z.string().trim().min(1),
    discovered: z
      .object({
        externalJobId: z.string().min(1),
        sourceUrl: z.url({ protocol: /^https?$/ }),
        raw: z.unknown(),
      })
      .strict(),
  })
  .strict();

/** 位置对应冻结列表的顺序，重试只继承已完成位置。 */
export const sourceJobDetailTaskPayloadSchema = z
  .object({
    sourceId: z.string().min(1),
    runId: z.string().min(1),
    items: z.array(itemSchema).min(1),
    completed: z.array(z.number().int().nonnegative()).optional(),
  })
  .strict();
const progressSchema = z.object({
  completed: z.array(z.number().int().nonnegative()),
  failures: z.array(z.object({ index: z.number().int().nonnegative(), message: z.string() })),
});

/** 重试与租约恢复共用检查点，丢弃旧错误。 */
function resume(value: unknown, result: unknown): unknown {
  const progress = progressSchema.safeParse(result);
  return progress.success
    ? { ...sourceJobDetailTaskPayloadSchema.parse(value), completed: progress.data.completed }
    : value;
}

/** 批次内按来源限流策略依次补全职位。 */
export function createSourceJobDetailTaskHandler(
  service: Pick<JobDetailService, 'run'>,
): TaskHandler<z.infer<typeof sourceJobDetailTaskPayloadSchema>, z.infer<typeof progressSchema>> {
  return {
    taskType: 'source.job-detail',
    payloadSchema: sourceJobDetailTaskPayloadSchema,
    outputSchema: progressSchema,
    defaultMaxAttempts: 3,
    leaseDurationMs: 10 * 60_000,
    retryPayload: resume,
    manualRetryPayload: resume,
    concurrencyKey: detailConcurrencyKey,
    async execute(context, payload) {
      const completed = new Set(payload.completed);
      const failures: z.infer<typeof progressSchema>['failures'] = [];
      const snapshot = (): z.infer<typeof progressSchema> => ({
        completed: [...completed],
        failures: [...failures],
      });
      let failure: TaskExecutionError | undefined;
      for (const [index, item] of payload.items.entries()) {
        if (completed.has(index)) continue;
        context.signal.throwIfAborted();
        try {
          await service.run(
            {
              ...item,
              sourceId: parseId(payload.sourceId, 'JobSource'),
              runId: parseId(payload.runId, 'SyncRun'),
              listContentHash: parseContentHash(item.listContentHash),
            },
            context.signal,
          );
          completed.add(index);
        } catch (error) {
          context.signal.throwIfAborted();
          const problem = isSourceError(error)
            ? new TaskExecutionError(
                sourceTaskErrors.get(error.category) ?? 'permanent',
                error.safeDiagnostic,
                {
                  ...(error.category === 'parse_changed' ? { retryable: true } : {}),
                  ...(error.retryAfterAt === null
                    ? {}
                    : { retryAfterAt: utcInstant(error.retryAfterAt) }),
                  cause: error,
                },
              )
            : new TaskExecutionError('permanent', '职位详情处理失败。', { cause: error });
          failures.push({ index, message: problem.safeSummary });
          // 1、访问受限时中止批次，保留未开始项和上游重试时间。
          if (
            isSourceError(error) &&
            ['rate_limited', 'access_blocked', 'invalid_config'].includes(error.category)
          ) {
            context.checkpoint?.(snapshot());
            throw problem;
          }
          failure ??= problem;
        }
        // 2、逐项保存进度，失去执行权时不得继续请求。
        context.checkpoint?.(snapshot());
      }
      if (failure)
        throw new TaskExecutionError(failure.category, failure.safeSummary, {
          cause: failure.cause,
          result: snapshot(),
          ...(failure.retryable === null ? {} : { retryable: failure.retryable }),
          ...(failure.retryAfterAt === null ? {} : { retryAfterAt: failure.retryAfterAt }),
        });
      return snapshot();
    },
  };
}
