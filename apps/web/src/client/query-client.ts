import { QueryClient, type Query } from '@tanstack/react-query';
import {
  revisionScopes,
  type RevisionScope,
  type RevisionSnapshot,
} from '@jobhunter/common/data-revisions';

/** 每个查询只声明改变其结果的分区。展示默认值变化也必须使裸 URL 重新求值。 */
export const queryPolicies = {
  jobs: {
    count: 12,
    minutes: 10,
    scopes: ['jobs', 'matching', 'profiles', 'settings', 'sources', 'extensions'],
  },
  calendar: { count: 3, minutes: 3, scopes: ['applications'] },
  dashboard: {
    count: 1,
    minutes: 10,
    scopes: [
      'jobs',
      'matching',
      'profiles',
      'settings',
      'sources',
      'extensions',
      'tasks',
      'applications',
    ],
  },
  tasks: { count: 6, minutes: 3, scopes: ['tasks', 'sources', 'agents', 'usage'] },
  sources: {
    count: 2,
    minutes: 10,
    scopes: ['sources', 'extensions', 'settings', 'profiles', 'tasks'],
  },
  sourceJobCounts: { count: 1, minutes: 1, scopes: ['jobs', 'extensions'] },
  extensions: { count: 2, minutes: 10, scopes: ['extensions', 'sources'] },
  usage: { count: 4, minutes: 3, scopes: ['usage', 'settings'] },
} satisfies Record<string, { count: number; minutes: number; scopes: RevisionScope[] }>;
export type QueryArea = keyof typeof queryPolicies;

/** 比较连续快照，宿主重启时不比较新旧实例的计数。 */
export function changedScopes(
  previous: RevisionSnapshot | undefined,
  next: RevisionSnapshot,
): readonly RevisionScope[] {
  if (!previous) return [];
  if (previous.instanceId !== next.instanceId || previous.serial > next.serial)
    return revisionScopes;
  return revisionScopes.filter((key) => previous.revisions[key] !== next.revisions[key]);
}

/** 缓存按每个标签页隔离，序列化字节预算只约束留存数据，不能驱逐屏幕上仍在使用的内容。 */
export function createPageClient(budget = 8 * 1024 * 1024): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        networkMode: 'always',
      },
    },
  });
  for (const [key, policy] of Object.entries(queryPolicies)) {
    client.setQueryDefaults([key], {
      gcTime: typeof window === 'undefined' ? Infinity : policy.minutes * 60_000,
    });
  }
  const cache = client.getQueryCache();
  const sizes = new Map<Query, number>();
  const encoder = new TextEncoder();
  let scheduled = false;
  function trim(): void {
    scheduled = false;
    const entries = [...sizes];
    let bytes = entries.reduce((sum, [, size]) => sum + size, 0);
    const counts = new Map<QueryArea, number>();
    // 1、从最新到最旧执行分区数量上限。2、从最旧开始回收剩余的超额字节。
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      if (!entry) continue;
      const [query, size] = entry;
      const key = query.queryKey[0] as QueryArea;
      const count = counts.get(key) ?? 0;
      if (!query.getObserversCount() && (size > budget || count >= queryPolicies[key].count)) {
        cache.remove(query);
        bytes -= size;
      } else counts.set(key, count + 1);
    }
    for (const [query, size] of entries) {
      if (bytes <= budget) break;
      if (!sizes.has(query) || query.getObserversCount()) continue;
      cache.remove(query);
      bytes -= size;
    }
  }
  cache.subscribe((event) => {
    const query = event.query as Query;
    if (!Object.hasOwn(queryPolicies, String(query.queryKey[0]))) return;
    if (event.type === 'removed') {
      sizes.delete(query);
      return;
    }
    if (
      event.type === 'added' ||
      event.type === 'observerAdded' ||
      (event.type === 'updated' && event.action.type === 'success')
    ) {
      const size = event.type === 'observerAdded' ? sizes.get(query) : undefined;
      sizes.delete(query);
      sizes.set(
        query,
        size ?? encoder.encode(JSON.stringify([query.queryKey, query.state.data])).length,
      );
    } else if (event.type !== 'observerRemoved') return;
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(trim);
    }
  });
  return client;
}

/** 仅允许同路径的查询复用。参数顺序、空字段和首个同名参数与页面读取约定一致。 */
export function canonicalSearch(search: string): string {
  const raw = new URLSearchParams(search);
  const key = new URLSearchParams();
  for (const name of raw.keys()) {
    const value = raw.get(name);
    if (value && !key.has(name)) key.set(name, value);
  }
  key.sort();
  return key.toString();
}

/** 读取只读 Web 数据，传递取消信号，异常响应不能作为成功快照留存。 */
export async function readPage<T>(url: string, signal: AbortSignal): Promise<T> {
  // 同一轮布局内卸载或改选的查询不发出网络请求。
  await Promise.resolve();
  signal.throwIfAborted();
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('页面数据读取失败。');
  const body = (await response.json()) as { data: T };
  if (body.data === undefined) throw new Error('页面响应缺少数据。');
  return body.data;
}
