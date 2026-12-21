import { z } from 'zod';
import type { TaskHandler } from '../tasks/contracts/model.js';
import { TaskExecutionError } from '../tasks/scheduling/retry-policy.js';
import type { CleanupService } from './cleanup-service.js';

/** 手动与计划清理共用的保留策略。 */
export const cleanupPolicySchema = z
  .object({
    sourceDetailsDays: z.number().int().min(1).max(3_650),
    observationsDays: z.number().int().min(1).max(3_650),
    failedAgentRunsDays: z.number().int().min(1).max(3_650),
  })
  .strict();
export type CleanupTaskPolicy = z.infer<typeof cleanupPolicySchema>;

export const defaultCleanupPolicy: CleanupTaskPolicy = {
  sourceDetailsDays: 30,
  observationsDays: 90,
  failedAgentRunsDays: 30,
};

/** 旧计划不含 action 时仍执行清理；预览与确认仅供设置页显式发布。 */
export const cleanupTaskPayloadSchema = z.union([
  cleanupPolicySchema.extend({ action: z.literal('run').default('run') }).strict(),
  cleanupPolicySchema.extend({ action: z.literal('preview') }).strict(),
  z.object({ action: z.literal('confirm'), confirmationToken: z.string().min(1) }).strict(),
]);

const cleanupCandidateSchema = z
  .object({
    kind: z.enum(['orphan_file', 'source_detail', 'observation', 'agent_run']),
    id: z.string(),
    relativePath: z.string().nullable(),
    bytes: z.number().int().nonnegative(),
    createdAt: z.number().int().nonnegative(),
  })
  .strict();

const cleanupPlanOutputSchema = z
  .object({
    kind: z.literal('cleanup'),
    candidates: z.array(cleanupCandidateSchema).readonly(),
    counts: z.record(z.string(), z.number().int().nonnegative()).readonly(),
    bytes: z.number().int().nonnegative(),
    warnings: z.array(z.string()).readonly(),
    plannedAt: z.number().int().nonnegative(),
    expiresAt: z.number().int().nonnegative(),
    confirmationToken: z.string().min(1),
  })
  .strict();

/** 清理任务输出。 */
export const cleanupTaskOutputSchema = z.union([
  z
    .object({ deleted: z.number().int().nonnegative(), bytes: z.number().int().nonnegative() })
    .strict(),
  cleanupPlanOutputSchema,
]);

/** 创建清理任务处理器。 */
export function createCleanupTaskHandler(
  input: { readonly cleanup: CleanupService } | { readonly unavailable: true },
): TaskHandler<z.infer<typeof cleanupTaskPayloadSchema>, z.infer<typeof cleanupTaskOutputSchema>> {
  return {
    taskType: 'maintenance.cleanup',
    queueKey: 'file.io',
    payloadSchema: cleanupTaskPayloadSchema,
    outputSchema: cleanupTaskOutputSchema,
    defaultMaxAttempts: 2,
    leaseDurationMs: 180_000,
    concurrencyKey: () => 'maintenance:cleanup',
    /** 执行应用适配器的该项操作。 */
    async execute(context, payload) {
      if ('unavailable' in input) {
        throw new TaskExecutionError('invalid_config', 'Cleanup service is not configured.');
      }
      if (payload.action === 'confirm')
        return input.cleanup.execute(payload.confirmationToken, { now: context.clock.now() });
      const plan = await input.cleanup.plan(payload, { now: context.clock.now() });
      if (payload.action === 'preview') return plan;
      return input.cleanup.execute(plan.confirmationToken, { now: context.clock.now() });
    },
  };
}
