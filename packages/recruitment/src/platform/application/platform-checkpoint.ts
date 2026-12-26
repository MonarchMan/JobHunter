import { contentHash } from '@jobhunter/common/domain';
import { z } from 'zod';
import type { PlatformProfileSearchPlan } from '../../contracts/profile-search.js';
import { platformSessionPageLimit, type PlatformProviderKey } from '../contracts/index.js';

/** 断点只含可重新核对的本地位置，不保存搜索词、认证信息和官网游标。 */
export const platformCheckpointSchema = z
  .object({
    scopeHash: z.string().regex(/^[a-f0-9]{64}$/),
    startedAt: z.number().int().nonnegative(),
    batchOffset: z.number().int().nonnegative(),
    batchLimit: z.number().int().min(1).max(20),
    completedBatches: z.number().int().nonnegative(),
    keywordBatches: z.array(z.number().int().nonnegative()).min(1).max(10),
  })
  .strict()
  .refine(
    (value) =>
      value.completedBatches <= value.batchLimit &&
      Math.max(...value.keywordBatches) === value.batchOffset + value.completedBatches,
  );

/** 批次起点相对搜索首页，完成数相对本轮起点。 */
export type PlatformCheckpoint = z.infer<typeof platformCheckpointSchema>;

/** 资料版本和有序的搜索条件共同限定范围，不能将旧位置用于另一次查询。 */
export function platformScopeHash(plan: PlatformProfileSearchPlan): string {
  return contentHash({
    profile: plan.profileVersionId,
    keywords: plan.keywords,
    filters: plan.filters,
  });
}

/** 仅限尚未结束的原轮次，期限不会因多次手动恢复而延长。 */
export function checkpointMatches(
  checkpoint: PlatformCheckpoint,
  plan: PlatformProfileSearchPlan,
  batchLimit: number,
  now: number,
  providerKey: PlatformProviderKey = 'boss',
): boolean {
  return (
    (providerKey === 'liepin' ||
      checkpoint.batchOffset + checkpoint.completedBatches < platformSessionPageLimit) &&
    checkpoint.startedAt <= now &&
    now - checkpoint.startedAt < 6 * 60 * 60_000 &&
    checkpoint.batchLimit === batchLimit &&
    checkpoint.completedBatches < batchLimit &&
    checkpoint.keywordBatches.length === plan.keywords.length &&
    checkpoint.scopeHash === platformScopeHash(plan)
  );
}
