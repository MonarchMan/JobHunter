import { setTimeout as delay } from 'node:timers/promises';
import {
  PageBoundary,
  SourceError,
  classifyStatus,
  type SourcePageCollectionPage,
} from '@jobhunter/recruitment/source-contracts';
import { runBrowserRequest, type BrowserCollector } from '../../shared/browser/collector.js';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import { sections } from './catalog.js';
import { detailPath, host, listPath, parseIcbcDetail, parseIcbcList } from './protocol.js';

/** 在匿名招聘页内按官网请求格式读取列表和详情，仅允许固定同源端点。 */
export const collectIcbcJobs: BrowserCollector = async (page, request) => {
  const section = Object.entries(sections).find(
    ([key]) => request.sourceKey === 'icbc.' + key,
  )?.[1];
  const size = officialSyncPageSize;
  if (
    !section ||
    request.url !== section.url + 'home/post' ||
    !request.allowedHosts.includes(host) ||
    request.listEndpointPath !== listPath ||
    request.pageSize !== size
  )
    throw new SourceError('invalid_config', 'ICBC recruitment portal differs.');
  const signal = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(request.operationTimeoutMs ?? 3600000),
  ]);
  const close = (): void => {
    void page.close().catch(() => undefined);
  };
  signal.addEventListener('abort', close, { once: true });
  const interval = Math.max(
    1000,
    request.minimumRequestIntervalMs ?? 0,
    request.requestIntervalMs ?? 0,
  );
  let last = 0;
  const read = async (path: string, params: Record<string, unknown>): Promise<unknown> => {
    await delay(Math.max(0, last + interval - Date.now()), undefined, { signal });
    const result = await runBrowserRequest(
      request,
      signal,
      () => {
        if (new URL(page.url()).origin !== 'https://' + host)
          throw new SourceError('access_blocked', 'ICBC navigation left the official site.');
        last = Date.now();
        return page.evaluate(
          async (input) => {
            const response = await fetch(input.path, {
              method: 'POST',
              mode: 'same-origin',
              redirect: 'error',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ public: { call_app: 'F-TRM' }, private: input.params }),
            });
            const retryAfter = response.headers.get('retry-after');
            const size = Number(response.headers.get('content-length'));
            const data = response.ok && size <= input.limit ? await response.arrayBuffer() : null;
            return {
              status: response.status,
              retryAfter,
              text: data && data.byteLength <= input.limit ? new TextDecoder().decode(data) : null,
            };
          },
          { path, params, limit: request.maximumResponseBytes },
        );
      },
      close,
    );
    const headers = new Headers();
    if (result.retryAfter) headers.set('retry-after', result.retryAfter);
    classifyStatus(result.status, headers);
    if (!result.text) throw new SourceError('parse_changed', 'ICBC response size differs.');
    try {
      return JSON.parse(result.text) as unknown;
    } catch {
      throw new SourceError('parse_changed', 'ICBC did not return a public JSON response.');
    }
  };
  try {
    // 1、打开官网招聘模块。网络许可仅覆盖实际请求，不覆盖等待间隔和入库。
    const response = await runBrowserRequest(request, signal, () =>
      page.goto(request.url, { waitUntil: 'domcontentloaded', timeout: request.timeoutMs }),
    );
    if (!response) throw new SourceError('temporary', 'ICBC landing page is unavailable.');
    classifyStatus(response.status(), new Headers(response.headers()));
    last = Date.now();
    const now = last;
    const boundary = new PageBoundary();
    const pages: SourcePageCollectionPage[] = [];
    const seen = new Set<string>();
    let reason: string | null = 'maximum_pages_reached';
    for (let number = 1; number <= request.maximumPages; number++) {
      const body = await read(listPath, {
        page: number,
        pageSize: size,
        struIds: '',
        recruitType: section.code,
      });
      const { dataList, total } = parseIcbcList(body, section, number, size);
      // 2、只有本轮未见且尚未过期的编号需要详情。健康探针最多检查一个在招岗位。
      const records = [];
      let sampled = false;
      for (const row of dataList) {
        const id = row.postId;
        if (row.enterEndTime < now || seen.has(id) || (request.probe && sampled)) {
          records.push({ id, expired: row.enterEndTime < now });
          continue;
        }
        seen.add(id);
        sampled = true;
        records.push(parseIcbcDetail(await read(detailPath, { postId: id }), row));
      }
      const batch = { page: number, records, total, url: request.url, capturedAt: Date.now() };
      if (request.onPage) await request.onPage(batch);
      else pages.push(batch);
      // 3、原始页决定结束边界，避免整页都已过期时漏掉后续仍开放的分行。
      const step = boundary.advance(
        dataList.map((row) => row.postId),
        size,
      );
      if (step !== 'next') {
        reason = step === 'terminal' ? null : step;
        break;
      }
    }
    return {
      pages,
      coverage: reason ? 'partial' : 'complete',
      diagnostics: { reason, retryable: false },
    };
  } catch (error) {
    // 浏览器断网、取消与单次超时沿用网络错误分类，不覆盖业务错误或响应校验失败。
    if (error instanceof SourceError) throw error;
    if (
      signal.aborted ||
      page.isClosed() ||
      (error instanceof Error && /Timeout|net::ERR_|Failed to fetch/iu.test(error.message))
    )
      throw new SourceError('temporary', 'ICBC public page request failed.', { cause: error });
    throw error;
  } finally {
    signal.removeEventListener('abort', close);
    close();
  }
};
