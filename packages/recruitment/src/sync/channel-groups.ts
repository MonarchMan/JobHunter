import type { SourceOverview } from '../ports/source-management.js';

/** 同一渠道的主来源先执行，补充来源随后。不同周期的来源不能提前触发。 */
export function channelGroups(
  sources: readonly SourceOverview[],
  schedule: (source: SourceOverview) => string = () => '',
): SourceOverview[][] {
  const groups = new Map<string, SourceOverview[]>();
  for (const source of sources) {
    const key = JSON.stringify([source.channelId, schedule(source)]);
    const group = groups.get(key) ?? [];
    group.push(source);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) =>
    group.sort(
      (a, b) =>
        a.coverageRole.localeCompare(b.coverageRole) || a.adapterKey.localeCompare(b.adapterKey),
    ),
  );
}

/** 同一成员集合生成相同的调度输入，避免手动与周期任务重复执行。 */
export function syncTarget(
  group: readonly SourceOverview[],
): { sourceId: SourceOverview['id'] } | { sourceIds: SourceOverview['id'][] } {
  const sourceIds = group.map((source) => source.id);
  if (!sourceIds[0]) throw new TypeError('Empty source channel.');
  return sourceIds.length === 1 ? { sourceId: sourceIds[0] } : { sourceIds };
}
