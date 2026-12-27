import { setTimeout as delay } from 'node:timers/promises';
import {
  classifyStatus,
  PageBoundary,
  SourceError,
  type SourcePageCollectionPage,
} from '@jobhunter/recruitment/source-contracts';
import { runBrowserRequest, type BrowserCollector } from '../../shared/browser/collector.js';
import { cmccPortals } from './catalog.js';
import { cmccEndpoint, cmccPageSize, parseCmccPage, type CmccKey } from './protocol.js';

/** 仅点击集团公开列表的下一页，读取页面自身收到的职位，不重放请求或保存浏览器状态。 */
export const collectCmccJobs: BrowserCollector = async (page, request, options) => {
  const key = request.sourceKey as CmccKey;
  if (
    !Object.hasOwn(cmccPortals, key) ||
    request.url !== cmccPortals[key].url ||
    !request.allowedHosts.includes('job.10086.cn') ||
    request.listEndpointPath !== cmccEndpoint ||
    request.pageSize !== cmccPageSize
  )
    throw new SourceError('invalid_config', 'CMCC public list identity differs.');
  const signal = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(request.operationTimeoutMs ?? request.timeoutMs),
  ]);
  const close = (): void => {
    void page.close().catch(() => undefined);
  };
  const timeout = request.timeoutMs;
  const pages: SourcePageCollectionPage[] = [];
  const maximum = Math.min(request.maximumPages, options.maximumPages ?? request.maximumPages);
  const seen = new Set<string>();
  const boundary = new PageBoundary();
  let duplicates = 0;
  let expected: number | null = null;
  let changed = false;
  let reason: string | null = 'maximum_pages_reached';
  /** 先核实入口和导航响应。失败时不等待原本就不会到达的职位接口。 */
  const open = async (number: number): Promise<void> => {
    if (number === 1) {
      const navigation = await page.goto(request.url, { waitUntil: 'domcontentloaded', timeout });
      if (navigation) classifyStatus(navigation.status(), new Headers(navigation.headers()));
    } else {
      await page.locator('.fenye #down[pageindex="' + String(number) + '"]').click({ timeout });
    }
    if (page.url() !== request.url)
      throw new SourceError('access_blocked', 'CMCC left the public job portal.');
  };
  signal.addEventListener('abort', close, { once: true });
  try {
    for (let number = 1; number <= maximum; number++) {
      // 1、在取得网络名额前等待；翻页时同时绑定目标页码和原站响应，避免读取旧页。
      if (number > 1) await delay(request.minimumRequestIntervalMs ?? 1000, undefined, { signal });
      const result = await runBrowserRequest(
        request,
        signal,
        async () => {
          const [response] = await Promise.all([
            page.waitForResponse(
              (r) =>
                r.url() === 'https://job.10086.cn' + cmccEndpoint &&
                r.request().method() === 'POST',
              { timeout },
            ),
            open(number),
          ]);
          classifyStatus(response.status(), new Headers(response.headers()));
          const bytes = await response.body();
          if (bytes.length > request.maximumResponseBytes)
            throw new SourceError('parse_changed', 'CMCC response exceeds size limit.');
          return parseCmccPage(
            bytes.toString('utf8'),
            response.request().postDataJSON(),
            key,
            number,
          );
        },
        close,
      );
      // 2、恰好一页时只有记录数。多页时末页的下一页仍显示，目标页码等于当前页。
      const nav = page.locator('p.fenye');
      const first = result.records[0];
      if (first)
        await page
          .locator('a[href="detail.html?id=' + first.id + '"]')
          .first()
          .waitFor({ state: 'attached', timeout });
      await nav.waitFor({ state: 'attached', timeout });
      if (number > 1)
        await nav.locator('.on[pageindex="' + String(number) + '"]').waitFor({ timeout });
      const next = await nav
        .locator('#down')
        .evaluateAll((items) =>
          items.length ? Number(items[0]?.getAttribute('pageindex')) : null,
        );
      if (
        (next !== null && next !== number && next !== number + 1) ||
        (number > 1 && next === null)
      )
        throw new SourceError('parse_changed', 'CMCC pagination controls differ.');
      const hasNext = next === number + 1;
      const ids = result.records.map((row) => row.id);
      const step = boundary.advance(ids, cmccPageSize, hasNext);
      if (number === 1) expected = result.total;
      changed ||= expected !== result.total;
      for (const id of ids) {
        if (seen.has(id)) duplicates++;
        seen.add(id);
      }
      // 3、先消费当前页再取下一页。接口总数只用于核实缺失证据。
      const current = {
        ...result,
        page: number,
        url: request.url,
        capturedAt: Date.now(),
        hasNext,
      };
      if (request.onPage) await request.onPage(current);
      else pages.push(current);
      if (step !== 'next') {
        reason = step === 'terminal' ? null : step;
        break;
      }
    }
    return {
      pages,
      coverage: reason ? 'partial' : 'complete',
      diagnostics: {
        reason,
        retryable: false,
        duplicateIds: duplicates,
        discoveredCount: seen.size,
        totalChanged: changed,
        expectedCount: expected,
        absenceReliable: !reason && !changed && !duplicates && expected === seen.size,
      },
    };
  } finally {
    signal.removeEventListener('abort', close);
  }
};
