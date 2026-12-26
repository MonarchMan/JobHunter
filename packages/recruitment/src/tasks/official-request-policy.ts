import type { AsyncSemaphore } from '@jobhunter/common/tasks';
import {
  SourceError,
  type SourcePageClient,
  type SourcePageRequestRunner,
  type SourceRateLimitPolicy,
  withAbort,
} from '@jobhunter/recruitment/source-contracts';
import { physicalSourceCatalog } from '../sources/catalog/industry-package.js';
import type { SourceComposition } from '../sources/catalog/runtime.js';

/** 基础速率保持不变，正间隔按单次申请传递，禁止积攒令牌后连续请求。 */
export function officialRequestPolicy(
  policy: SourceRateLimitPolicy,
  intervalMs: number,
): SourceRateLimitPolicy {
  if (intervalMs === 0) return policy;
  return { ...policy, minimumIntervalMs: Math.max(60_000 / policy.requestsPerMinute, intervalMs) };
}

/** 仅绑定来源预算，浏览器入池后由驱动在每次实际发送时申请许可。 */
export function limitSourcePage(
  client: SourcePageClient,
  semaphore: AsyncSemaphore,
  policyFor: (key: string, intervalMs?: number) => SourceRateLimitPolicy,
  catalog: SourceComposition['catalog'],
  defaultIntervalMs: number,
): SourcePageClient {
  const collect = client.collect?.bind(client);
  // 1、仅按物理来源登记的入口授权，不能信任页面提供的域名。
  const origins = new Map(
    physicalSourceCatalog(catalog).map(({ source }) => [
      source.adapterKey,
      new URL(source.baseUrl).origin,
    ]),
  );
  const runner = (key: string, intervalMs?: number): SourcePageRequestRunner => {
    const source = { ...policyFor(key, intervalMs), key };
    return async (signal, send) => {
      try {
        // 2、同一来源与 HTTP 共用预算。页面忽略中断时，许可也须随整轮取消归还。
        return await semaphore.run(signal, () => withAbort(signal, send), source);
      } catch (error) {
        if (signal.aborted)
          throw new SourceError('temporary', 'Browser request was cancelled.', { cause: error });
        throw error;
      }
    };
  };
  return {
    snapshot: (request) =>
      client.snapshot({
        ...request,
        runRequest: runner(request.sourceKey, request.requestIntervalMs),
      }),
    ...(collect
      ? {
          collect(request) {
            const key = request.rateLimitKey ?? request.sourceKey;
            const intervalMs = request.requestIntervalMs ?? defaultIntervalMs;
            const catalogOrigin = origins.get(key);
            return collect({
              ...request,
              // 3、首屏列表可以晚于导航，后续还需遵守页面自身的最短等待。
              ...(intervalMs > 0
                ? {
                    minimumRequestIntervalMs: Math.max(
                      intervalMs,
                      request.minimumRequestIntervalMs ?? 0,
                    ),
                  }
                : {}),
              runRequest: runner(key, intervalMs),
              ...(catalogOrigin ? { catalogOrigin } : {}),
            });
          },
        }
      : {}),
  };
}
