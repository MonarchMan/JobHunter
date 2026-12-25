'use client';

import { QueryClientProvider, QueryClient } from '@tanstack/react-query';
import { usePathname } from 'next/navigation.js';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import {
  revisionScopes,
  type RevisionScope,
  type RevisionSnapshot,
} from '@jobhunter/common/data-revisions';
import {
  changedScopes,
  createPageClient,
  queryPolicies,
  type QueryArea,
} from '../../src/client/query-client.js';

/** 丢弃损坏的事件，不能用半份计数覆盖上次成功的游标。 */
function validSnapshot(snapshot: Partial<RevisionSnapshot> | null): snapshot is RevisionSnapshot {
  const revisions = snapshot?.revisions;
  return (
    !!revisions &&
    !!snapshot.changedAt &&
    typeof snapshot.instanceId === 'string' &&
    Number.isSafeInteger(snapshot.serial) &&
    revisionScopes.every((scope) => Number.isSafeInteger(revisions[scope]))
  );
}

let connected = false;
/** 长连接不可用时任务页回退到原有轻量探测。 */
export function hasRevisionStream(): boolean {
  return connected;
}

const changeEvent = 'jobhunter:data-changed';

/** 仍由服务端装配的区块沿用自己的刷新入口，尊重暂停和忙态。 */
export function onDataChange(scopes: readonly RevisionScope[], refresh: () => void): () => void {
  const listen = (event: Event): void => {
    if ((event as CustomEvent<RevisionScope[]>).detail.some((scope) => scopes.includes(scope)))
      refresh();
  };
  window.addEventListener(changeEvent, listen);
  return () => {
    window.removeEventListener(changeEvent, listen);
  };
}

/** 每个可见标签页只持有一条流。合并密集提交，离开和隐藏时撤销监听与唤醒。 */
export function subscribeChanges(client: QueryClient): () => void {
  let stream: EventSource | undefined;
  const reading = new Set<QueryArea>();
  const repeat = new Set<QueryArea>();
  let disposed = false;
  let previous: RevisionSnapshot | undefined;
  let timer: number | undefined;
  let fallback: number | undefined;
  const dirty = new Set<RevisionScope>();
  // 持续提交时只保留一次待重读，避免慢查询被后续通知持续中止。
  const invalidate = (area: QueryArea): void => {
    if (reading.has(area)) {
      repeat.add(area);
      return;
    }
    reading.add(area);
    const queryKey = [area];
    const inFlight = client.isFetching({ queryKey, type: 'active' }) > 0;
    void client.invalidateQueries({ queryKey }, { cancelRefetch: false }).finally(() => {
      reading.delete(area);
      const again = repeat.delete(area);
      if (disposed || !(inFlight || again)) return;
      if (document.hidden) {
        void client.invalidateQueries({ queryKey, refetchType: 'none' });
        return;
      }
      invalidate(area);
    });
  };
  const flush = (): void => {
    timer = undefined;
    if (document.hidden || !dirty.size) return;
    const scopes = [...dirty];
    dirty.clear();
    for (const area of Object.keys(queryPolicies) as QueryArea[]) {
      const policy: readonly RevisionScope[] = queryPolicies[area].scopes;
      if (scopes.some((scope) => policy.includes(scope))) {
        invalidate(area);
      }
    }
    window.dispatchEvent(new CustomEvent(changeEvent, { detail: scopes }));
  };
  const stop = (): void => {
    connected = false;
    stream?.close();
    stream = undefined;
    window.clearTimeout(timer);
    window.clearInterval(fallback);
    timer = undefined;
  };
  const connect = (): void => {
    stop();
    if (document.hidden) return;
    // 兜底校验覆盖进程在提交和发出通知之间退出，以及长期断线。
    let checks = 0;
    fallback = window.setInterval(() => {
      // 健康连接只在连续五分钟没有有效读取时兜底，失联后按分钟重试。
      if (!document.hidden && (!connected || ++checks % 5 === 0))
        void client.refetchQueries(
          {
            type: 'active',
            stale: true,
            predicate: (q) =>
              connected
                ? Date.now() - q.state.dataUpdatedAt >= 270_000
                : !['tasks', 'usage'].includes(String(q.queryKey[0])),
          },
          { cancelRefetch: false },
        );
    }, 60_000);
    if (typeof EventSource === 'undefined') return;
    const events = new EventSource('/api/data-revisions');
    stream = events;
    events.onerror = () => {
      if (stream === events) connected = false;
    };
    events.onmessage = (event: MessageEvent<string>) => {
      if (stream !== events) return;
      let next: Partial<RevisionSnapshot> | null;
      try {
        next = JSON.parse(event.data) as RevisionSnapshot;
      } catch {
        return;
      }
      if (!validSnapshot(next)) return;
      connected = true;
      // 首屏读取与建立订阅之间的提交按服务端时间补齐，不额外重复请求完整页面。
      if (!previous) {
        for (const query of client.getQueryCache().getAll()) {
          if (
            !Object.hasOwn(queryPolicies, String(query.queryKey[0])) ||
            !query.state.dataUpdatedAt
          )
            continue;
          const policy = queryPolicies[query.queryKey[0] as QueryArea];
          for (const scope of policy.scopes) {
            if ((next.changedAt[scope] ?? 0) > query.state.dataUpdatedAt) dirty.add(scope);
          }
        }
      }
      const reset = previous && previous.instanceId !== next.instanceId;
      for (const scope of changedScopes(previous, next)) dirty.add(scope);
      previous = next;
      if (reset) client.removeQueries({ type: 'inactive' });
      if (dirty.size && timer === undefined) timer = window.setTimeout(flush, reset ? 0 : 800);
    };
    if (previous)
      void client.refetchQueries({ type: 'active', stale: true }, { cancelRefetch: false });
  };
  const restore = (event: PageTransitionEvent): void => {
    if (event.persisted) connect();
  };
  document.addEventListener('visibilitychange', connect);
  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', restore);
  connect();
  return () => {
    disposed = true;
    document.removeEventListener('visibilitychange', connect);
    window.removeEventListener('pagehide', stop);
    window.removeEventListener('pageshow', restore);
    stop();
  };
}

/** 对话直接按会话刷新。首次进入其他页面后，保留分区订阅以维护跨页缓存。 */
function RevisionSubscription({ client }: { client: QueryClient }): null {
  const conversation = usePathname() === '/interview';
  const [enabled, setEnabled] = useState(!conversation);
  useEffect(() => {
    if (!conversation) setEnabled(true);
  }, [conversation]);
  useEffect(() => (enabled ? subscribeChanges(client) : undefined), [client, enabled]);
  return null;
}

/** 首次服务端渲染和浏览器各自拥有客户端，避免用户数据在服务端请求间共享。 */
export function PageQueries({ children }: { children: ReactNode }): ReactElement {
  // 服务端只生成一次首屏，不重复序列化整张表来计算跨导航留存预算。
  const [client] = useState(() =>
    typeof window === 'undefined' ? new QueryClient() : createPageClient(),
  );
  return (
    <QueryClientProvider client={client}>
      <RevisionSubscription client={client} />
      {children}
    </QueryClientProvider>
  );
}
