import type { SourceRateLimitPolicy } from '@jobhunter/recruitment/source-contracts';

/** 基础速率保持不变，正间隔按单次申请传递，禁止积攒令牌后连续请求。 */
export function officialRequestPolicy(
  policy: SourceRateLimitPolicy,
  intervalMs: number,
): SourceRateLimitPolicy {
  if (intervalMs === 0) return policy;
  return { ...policy, minimumIntervalMs: Math.max(60_000 / policy.requestsPerMinute, intervalMs) };
}
