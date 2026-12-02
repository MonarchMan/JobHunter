import { parseId } from '@jobhunter/common/domain';
import { z } from 'zod';
import type {
  ExternalResearchBrowserPolicy,
  ExternalResearchExecutor,
  ExternalResearchExecutorKey,
} from '../ports/external-research.js';
import { ExternalResearchExecutorError } from '../ports/external-research.js';
import type { InterviewResearchRepository } from '../ports/interview-research.js';
import { TaskExecutionError, type TaskHandler } from '@jobhunter/common/tasks';
import type { ExperienceResearchService } from './research-service.js';
import { createCommunityResearchCollectionPlan } from './research-collection-plan.js';

/** 外部研究任务的持久化输入，绑定请求版本和执行器。 */
export const experienceResearchTaskPayloadSchema = z
  .object({
    requestId: z.uuid(),
    requestFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
    expectedRevision: z.number().int().nonnegative(),
    executorKey: z.enum(['configured-model', 'codex-local', 'claude-local']),
  })
  .strict();

/** 外部研究任务的输出，记录导入包和外部会话结果。 */
export const experienceResearchTaskOutputSchema = z
  .object({
    requestId: z.uuid(),
    bundleFileId: z.string().regex(/^[0-9a-f]{64}$/),
    bundleFileVersionNo: z.number().int().min(1).max(5),
    candidateCount: z.number().int().nonnegative(),
    externalSessionId: z.string().max(500).nullable(),
  })
  .strict();

/** 创建联网研究任务处理器，执行外部 Agent 并导入规范化结果。 */
export function createExperienceResearchTaskHandler(
  input:
    | {
        readonly repository: InterviewResearchRepository;
        readonly service: ExperienceResearchService;
        readonly executors: readonly ExternalResearchExecutor[];
      }
    | { readonly unavailable: true },
): TaskHandler<
  z.infer<typeof experienceResearchTaskPayloadSchema>,
  z.infer<typeof experienceResearchTaskOutputSchema>
> {
  // 1、建立执行器索引；2、校验请求快照；3、生成 Prompt 与采集计划；4、执行并导入结果。
  const executors = new Map<ExternalResearchExecutorKey, ExternalResearchExecutor>();
  if (!('unavailable' in input)) {
    for (const executor of input.executors) {
      if (executors.has(executor.key)) {
        throw new TypeError(`Duplicate external research executor: ${executor.key}`);
      }
      executors.set(executor.key, executor);
    }
  }
  return {
    taskType: 'interview.experience-research.execute',
    payloadSchema: experienceResearchTaskPayloadSchema,
    outputSchema: experienceResearchTaskOutputSchema,
    defaultMaxAttempts: 2,
    leaseDurationMs: 20 * 60_000,
    lateCancellationPolicy: 'complete',
    concurrencyKey: (payload) => `experience-research:${payload.requestId}`,
    /** 执行应用适配器的该项操作。 */
    async execute(context, payload) {
      if ('unavailable' in input) {
        throw new TaskExecutionError('invalid_config', 'Local research executor is unavailable.');
      }
      const requestId = parseId(payload.requestId, 'ExperienceResearchRequest');
      const detail = input.repository.getRequest(requestId);
      // 导入事务成功后执行器可能崩溃；重试复用已提交结果，不再次调用模型或覆盖审核。
      if (
        context.taskId &&
        detail?.request.currentTaskId === context.taskId &&
        detail.request.requestFingerprint === payload.requestFingerprint &&
        detail.request.state !== 'ready' &&
        detail.request.bundleFileId &&
        detail.request.bundleFileVersionNo
      ) {
        return {
          requestId,
          bundleFileId: detail.request.bundleFileId,
          bundleFileVersionNo: detail.request.bundleFileVersionNo,
          candidateCount: detail.experiences.length,
          externalSessionId: null,
        };
      }
      const executor = executors.get(payload.executorKey);
      if (
        detail?.request.requestFingerprint !== payload.requestFingerprint ||
        detail.request.revision !== payload.expectedRevision ||
        detail.request.state !== 'ready' ||
        (context.taskId !== undefined && detail.request.currentTaskId !== context.taskId)
      ) {
        throw new TaskExecutionError('cancelled', 'Research request context is stale.');
      }
      if (!executor) {
        throw new TaskExecutionError(
          'invalid_config',
          `Research executor ${payload.executorKey} is unavailable.`,
        );
      }
      try {
        const [prompt, outputSchema] = await Promise.all([
          input.service.prompt(requestId, context.signal, false),
          input.service.schema(requestId, context.signal),
        ]);
        const maximumSearches = Math.min(
          10,
          Math.max(3, Math.ceil(detail.request.brief.maxSources / 2)),
        );
        const maximumPages = Math.min(20, Math.max(5, detail.request.brief.maxSources * 2));
        const browserPolicy: ExternalResearchBrowserPolicy = {
          allowedDomains: detail.request.brief.allowedDomains,
          blockedDomains: detail.request.brief.blockedDomains,
          maximumSearches,
          maximumPages,
          maximumReadCalls: maximumPages,
          maximumPageCharacters: 40_000,
          maximumTotalCharacters: Math.min(200_000, detail.request.brief.maxSources * 40_000),
          navigationTimeoutMs: 20_000,
        };
        const result = await executor.execute(
          {
            requestId,
            requestFingerprint: payload.requestFingerprint,
            maximumQuestionsPerSource: detail.request.brief.maxQuestionsPerSource,
            ...(context.taskId ? { taskId: context.taskId } : {}),
            prompt,
            outputSchema,
            collectionPlan: createCommunityResearchCollectionPlan(
              detail.request.brief,
              maximumSearches,
            ),
            browserPolicy,
            maximumOutputBytes: 2 * 1024 * 1024,
            timeoutMs: 15 * 60_000,
          },
          context.signal,
        );
        context.signal.throwIfAborted();
        await input.service.deliverResult(
          payload.requestId,
          new TextEncoder().encode(result.bundleText),
        );
        const imported = await input.service.checkResult({
          requestId,
          expectedRevision: payload.expectedRevision,
          ...(context.taskId === undefined ? {} : { taskId: context.taskId }),
          signal: context.signal,
        });
        if (!imported.request.bundleFileId || !imported.request.bundleFileVersionNo) {
          throw new TaskExecutionError('validation_failed', 'Research bundle was not persisted.');
        }
        return {
          requestId,
          bundleFileId: imported.request.bundleFileId,
          bundleFileVersionNo: imported.request.bundleFileVersionNo,
          candidateCount: imported.experiences.length,
          externalSessionId: result.externalSessionId,
        };
      } catch (error) {
        if (error instanceof TaskExecutionError) throw error;
        if (
          context.signal.aborted ||
          (error instanceof DOMException && error.name === 'AbortError')
        ) {
          throw new TaskExecutionError('cancelled', 'Research execution was cancelled.', {
            cause: error,
          });
        }
        if (error instanceof ExternalResearchExecutorError) {
          const category =
            error.category === 'missing' || error.category === 'invalid_config'
              ? 'invalid_config'
              : error.category === 'temporary'
                ? 'io_temporary'
                : error.category === 'cancelled'
                  ? 'cancelled'
                  : 'permanent';
          throw new TaskExecutionError(category, error.message, { cause: error });
        }
        throw new TaskExecutionError(
          'validation_failed',
          'External research result was rejected.',
          {
            cause: error,
          },
        );
      }
    },
  };
}
