import {
  canonicalizeJobTaxonomy,
  type CanonicalJobFamily,
  type JobTaxonomy,
  type NormalizedJob,
} from '@jobhunter/recruitment/domain';
import type {
  DiscoverContext,
  DiscoveryEvent,
  JobSourceAdapter,
} from '@jobhunter/recruitment/source-contracts';

/** 只缩小已覆盖全部目标的请求。综合桶不证明目标存在，但必须随目标一起保留。 */
export function selectCategoryIds(
  adapter: JobSourceAdapter,
  families: readonly CanonicalJobFamily[],
): string[] | undefined {
  const rows = adapter.categories;
  if (!rows?.length || !families.length || families.includes('其他')) return;
  const matched = new Set<CanonicalJobFamily>();
  const ids = new Set<string>();
  for (const [id, , target] of rows) {
    const candidates = typeof target === 'string' ? [target] : target;
    if (!candidates.length) ids.add(id);
    for (const family of candidates) {
      if (!families.includes(family)) continue;
      matched.add(family);
      ids.add(id);
    }
  }
  if (!families.every((family) => matched.has(family))) return;
  // 父节点覆盖全部子类时保留全量，避免不必要地阻止缺失判定。
  const coveredByParent = (id: string): boolean =>
    adapter.categoryAncestors?.(id).some((parent) => ids.has(parent)) ?? false;
  if (rows.every(([id]) => ids.has(id) || coveredByParent(id))) return;
  const selected = [...ids].filter((id) => !coveredByParent(id));
  if (!selected.length || selected.length > (adapter.singleCategoryOnly ? 1 : 100)) return;
  return selected;
}

/** 受限查询只证明返回职位的状态，包括空结果在内均不得累计缺失。 */
export async function* discoverByFamily(
  adapter: JobSourceAdapter,
  families: readonly CanonicalJobFamily[],
  context: DiscoverContext<unknown>,
): AsyncIterable<DiscoveryEvent> {
  const categoryIds = selectCategoryIds(adapter, families);
  if (!categoryIds) {
    yield* adapter.discover(context);
    return;
  }
  for await (const event of adapter.discover({ ...context, categoryIds })) {
    if (event.type !== 'complete') {
      yield event;
      continue;
    }
    yield {
      ...event,
      diagnostics: {
        reason: null,
        retryable: false,
        ...event.diagnostics,
        absenceReliable: false,
      },
    };
  }
}

/** 列表与延迟详情共用归类。仅用无歧义的官网证据补缺，不能从请求条件推断职位方向。 */
export function sourceTaxonomy(
  adapter: JobSourceAdapter,
  raw: unknown,
  job: Pick<NormalizedJob, 'title' | 'department' | 'jobFamily' | 'jobSubfamily'>,
): JobTaxonomy {
  return canonicalizeJobTaxonomy(job, mappedDirection(adapter, raw));
}

/** 父类和多标签必须指向一致的大类。没有逐行编号的门户不能从请求反推归属。 */
function mappedDirection(adapter: JobSourceAdapter, raw: unknown): JobTaxonomy | undefined {
  if (!adapter.categories) return;
  const value = adapter.categoryId?.(raw);
  const keys = typeof value === 'string' ? [value] : value;
  if (!keys?.length) return;
  const rows = [];
  for (const key of keys) {
    const matches = adapter.categories.filter(([id, name, , , response]) =>
      response ? response === key : id === key || name === key,
    );
    if (!matches.length) return;
    rows.push(...matches);
  }
  const family = rows[0]?.[2];
  if (typeof family !== 'string' || rows.some((row) => row[2] !== family)) return;
  const direction = rows[0]?.[3];
  return {
    jobFamily: family,
    jobSubfamily: direction && rows.every((row) => row[3] === direction) ? direction : null,
  };
}
