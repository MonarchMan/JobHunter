import { setTimeout as delay } from 'node:timers/promises';
import {
  SourceError,
  type SourcePageCollection,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import {
  didiSites,
  didiPageNumbers,
  parseDidiPage,
  parseDidiMokaJob,
  validateDidiCollection,
} from './protocol.js';
import { didiMokaRuntimeReady, invokeDidiMoka } from './native.js';
import type { Page, Response } from 'playwright';
import type {
  BrowserCollectionOptions,
  BrowserPageSession,
} from '../../shared/browser/collector.js';
import { checkMokaNavigation, checkMokaResponse } from '../../shared/moka/navigation.js';

/** 只驱动滴滴官方 Moka 公开列表/详情；页面、超时与清理由 Worker 管理。 */
export async function collectDidiMoka(
  page: Page,
  request: SourcePageCollectionRequest,
  options: BrowserCollectionOptions,
  session?: BrowserPageSession,
): Promise<SourcePageCollection> {
  if (
    request.sourceKey !== 'didi.intern' &&
    request.sourceKey !== 'didi.campus' &&
    request.sourceKey !== 'didi.campus.elite'
  )
    throw new SourceError('parse_changed', 'Unknown Didi browser source.');
  const key = request.sourceKey;
  const site = didiSites[key];
  const size = site.pageSize;
  const detail = request.responseShape === 'didi-moka-detail';
  const id =
    detail && request.url.startsWith(site.detail) ? request.url.slice(site.detail.length) : null;
  if (
    !request.allowedHosts.includes(site.host) ||
    (detail ? !id || !/^[\da-f-]{36}$/i.test(id) : request.url !== site.entry) ||
    request.listEndpointPath !==
      (detail ? '/api/outer/ats-apply/website/job' : '/api/outer/ats-apply/website/jobs/v2') ||
    request.pageSize !== size
  )
    throw new SourceError('parse_changed', 'Didi browser request identity changed.');
  const signal = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(request.operationTimeoutMs ?? 300000),
  ]);
  const close = (): void => {
    void page.close().catch(() => undefined);
  };
  signal.addEventListener('abort', close, { once: true });
  // 复用详情不再导航，宿主为本次操作预扣的额度直接用于第一条请求。
  let prepaid = session?.lastRequestAt !== undefined;
  let last = session?.lastRequestAt ?? Date.now();
  const entry = new URL(site.entry);
  /** 同域不同租户不可混用，复用前仍核对当前页面。 */
  const checkPortal = (): void => {
    const current = new URL(page.url());
    if (current.origin !== entry.origin || current.pathname !== entry.pathname)
      throw new SourceError('access_blocked', 'Didi browser left the official site.');
  };
  /** 单请求有截止时间；对外使用安全摘要，底层异常供日志诊断。 */
  const invoke = async (input: Parameters<typeof invokeDidiMoka>[0]): Promise<unknown> => {
    if (signal.aborted) throw new SourceError('temporary', 'Didi collection was aborted.');
    await delay(
      Math.max(0, last + Math.max(5000, request.minimumRequestIntervalMs ?? 0) - Date.now()),
      undefined,
      { signal },
    );
    if (!prepaid) await request.beforeRequest?.(signal);
    prepaid = false;
    checkPortal();
    last = Date.now();
    if (session) session.lastRequestAt = last;
    // 官网客户端可能把 HTTP 拒绝包装成通用脚本异常，仅核对本次职位请求的状态。
    let failed: Response | undefined;
    const observe = (response: Response): void => {
      if (response.status() < 400) return;
      const url = new URL(response.url());
      if (url.origin === entry.origin && url.pathname === request.listEndpointPath)
        failed = response;
    };
    page.on('response', observe);
    const timer = setTimeout(close, request.timeoutMs);
    try {
      const result = await page.evaluate(invokeDidiMoka, input);
      if (failed) checkMokaResponse(failed);
      if (Buffer.byteLength(JSON.stringify(result)) > request.maximumResponseBytes)
        throw new SourceError('parse_changed', 'Didi response exceeds size limit.');
      return result;
    } catch (error) {
      if (error instanceof SourceError) throw error;
      if (failed) checkMokaResponse(failed);
      throw new SourceError(
        page.isClosed() ? 'temporary' : 'parse_changed',
        'Didi official client call failed.',
        { cause: error },
      );
    } finally {
      clearTimeout(timer);
      page.off('response', observe);
    }
  };
  try {
    // 1、无职位列表的公开首页初始化原始客户端，不使用用户 profile 或登录态。
    if (signal.aborted) throw new SourceError('temporary', 'Didi collection was aborted.');
    if (!prepaid) {
      const navigation = await page.goto(site.entry.replace('#/jobs', '#/'), {
        waitUntil: 'domcontentloaded',
        timeout: request.timeoutMs,
      });
      checkPortal();
      await checkMokaNavigation(page, navigation);
      await page
        .waitForFunction(didiMokaRuntimeReady, undefined, { timeout: request.timeoutMs })
        .catch((error: unknown) => {
          throw new SourceError(
            signal.aborted ||
              page.isClosed() ||
              (error instanceof Error && error.name === 'TimeoutError')
              ? 'temporary'
              : 'parse_changed',
            'Didi official runtime did not become ready.',
            { cause: error },
          );
        });
    }
    // 2、详情集合只允许单个已知 ID；不得遍历候选人、相似职位或投递接口。
    if (detail && id) {
      const job = parseDidiMokaJob(await invoke({ key, operation: 'detail', id }), key, true);
      if (job.id !== id) throw new SourceError('parse_changed', 'Didi detail identity differs.');
      return {
        coverage: 'complete',
        pages: [{ page: 1, url: request.url, records: [job], total: 1, capturedAt: Date.now() }],
      };
    }
    const pages: SourcePageCollection['pages'][number][] = [];
    const read = async (number: number): Promise<ReturnType<typeof parseDidiPage>> => {
      const parsed = parseDidiPage(
        await invoke({ key, operation: 'list', page: number, pageSize: size }),
        key,
      );
      pages.push({
        page: number,
        url: site.entry,
        records: parsed.records,
        total: parsed.total,
        capturedAt: Date.now(),
      });
      return parsed;
    };
    // 3、总数用于首尾采样，顺序采集以返回的短页为终点。
    let current = await read(1);
    const total = current.total;
    const maximum = Math.min(request.maximumPages, options.maximumPages ?? request.maximumPages);
    const sampling = request.pageSampling ?? options.pageSampling ?? 'sequential';
    const sampled = sampling === 'first-last' && Math.ceil(total / size) > maximum && maximum >= 2;
    const numbers = sampled
      ? didiPageNumbers(total, size, maximum, sampling)
      : Array.from({ length: maximum }, (_, index) => index + 1);
    let stalled = false;
    for (const number of numbers.slice(1)) {
      if (!sampled && current.records.length < size) break;
      const next = await read(number);
      if (
        !sampled &&
        next.records.length === size &&
        next.records.every((record, index) => record.id === current.records[index]?.id)
      ) {
        stalled = true;
        break;
      }
      current = next;
    }
    const partial = sampled || stalled || current.records.length >= size;
    return validateDidiCollection(
      {
        pages,
        coverage: partial ? 'partial' : 'complete',
        diagnostics: {
          reason: stalled
            ? 'pagination_not_advanced'
            : partial
              ? sampled
                ? 'sampled_pages'
                : 'maximum_pages_reached'
              : null,
          retryable: false,
        },
      },
      key,
      size,
    );
  } catch (error) {
    if (error instanceof SourceError) throw error;
    throw new SourceError('temporary', 'Didi browser collection failed.', { cause: error });
  } finally {
    signal.removeEventListener('abort', close);
    if (!session) await page.close().catch(() => undefined);
  }
}
