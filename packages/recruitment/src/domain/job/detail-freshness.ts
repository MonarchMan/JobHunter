/** 以实际抓取时间计算详情有效期。仅可靠修改时间已参与列表比对时延长复用。 */
export function isJobDetailFresh(fetchedAt: number, now: number, hasUpdateTime: boolean): boolean {
  if (!Number.isSafeInteger(fetchedAt) || fetchedAt < 0 || !Number.isSafeInteger(now)) return false;
  const lifetimeMs = (hasUpdateTime ? 36 : 6) * 60 * 60_000;
  return now >= fetchedAt && now - fetchedAt < lifetimeMs;
}
