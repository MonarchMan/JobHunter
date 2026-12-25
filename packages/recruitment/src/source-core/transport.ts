import type { SourcePageClient, SourcePageCollection } from './contract.js';
import type { SourceHttpClient } from './http-client.js';

/** 把来源别名和子门户的网络请求归到实际注册的限流策略，探活只读首屏。 */
export function sourceTransport(
  key: string,
  http: SourceHttpClient,
  page?: SourcePageClient,
  options: {
    probe?: boolean;
    syncScope?: AsyncDisposableStack;
    requestIntervalMs?: number | undefined;
  } = {},
): { http: SourceHttpClient; page?: SourcePageClient } {
  const { probe, syncScope, requestIntervalMs } = options;
  const bound: SourceHttpClient = {
    request: (request) => http.request({ ...request, sourceKey: key, requestIntervalMs }),
  };
  if (!page) return { http: bound };
  const collect = page.collect?.bind(page);
  const client: SourcePageClient = {
    snapshot: (request) => page.snapshot({ ...request, sourceKey: key, requestIntervalMs }),
    ...(collect
      ? {
          collect: (request) =>
            collect({
              ...request,
              rateLimitKey: key,
              requestIntervalMs,
              ...(syncScope ? { syncScope } : {}),
              ...(probe
                ? { probe: true, maximumPages: 1, pageSampling: 'sequential' as const }
                : {}),
            }),
        }
      : {}),
  };
  return { http: bound, page: client };
}

/** 探活主动限制到首页不等于采集中断，其他覆盖异常均不能证明入口可用。 */
export function validProbe(collection: SourcePageCollection): boolean {
  return (
    collection.coverage === 'complete' ||
    (collection.coverage === 'partial' &&
      collection.pages.length === 1 &&
      collection.diagnostics?.reason === 'maximum_pages_reached')
  );
}

/** 对不主动响应取消的传输也执行截止时间，完成后解除监听。 */
export async function withAbort<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  const aborted = Promise.withResolvers<never>();
  const cancel = (): void => {
    aborted.reject(signal.reason);
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await Promise.race([
      aborted.promise,
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return operation();
      }),
    ]);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
